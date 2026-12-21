"use client";

import "client-only";

import { useReducer, useRef, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import type { useAttachments } from "@/features/chat/hooks/use-attachments";
import type { DraftAttachment } from "@/features/chat/lib/prepare-attachment";
import { viewOf, type Msg } from "@/features/chat/lib/chat-wire";
import { runChatTurn } from "@/features/chat/hooks/run-chat-turn";
import { initialTurnState, turnReducer, type Pending } from "@/features/chat/lib/turn-state";
import { withTruncatedMarks } from "@/features/chat/lib/truncated-replies";
import { randomId } from "@/shared/lib/utils";
import { useT } from "@/shared/i18n/provider";

// The state machine of a chat turn: history, running request, error, retry, regenerate, edit, abort. <Chat> only holds the
// interface together.
export function useChatTurn({
  projectId,
  initialMessages,
  initialConversationId,
  initialInput,
  fromPromptId,
  needsKey,
  freePromptsLeft,
  attachments,
  clearAttachNotice,
}: {
  projectId?: string;
  initialMessages?: Msg[];
  initialConversationId?: string;
  initialInput?: string;
  /** The saved prompt from "Use as starting point" (?from=); the first turn sends it along. */
  fromPromptId?: string;
  needsKey: boolean;
  /** Free prompts when the page loads; null or missing outside the free allowance. */
  freePromptsLeft?: number | null;
  attachments: ReturnType<typeof useAttachments>;
  clearAttachNotice: () => void;
}) {
  const t = useT();
  const router = useRouter();
  // The turn's state is in turn-state.ts (fields and their meaning), runChatTurn reports events to it.
  const [state, dispatch] = useReducer(turnReducer, undefined, () =>
    initialTurnState({
      messages: withTruncatedMarks(initialMessages),
      input: initialInput,
      conversationId: initialConversationId,
      needsKey,
      freePromptsLeft,
    })
  );
  const { messages, conversationId, input, loading, pending } = state;
  const setInput = useCallback((value: string) => dispatch({ type: "inputChanged", value }), []);
  // Mirrors `pending` for event handlers (stop()) and for the commit guard;
  // synced in an effect rather than assigned during render.
  const pendingRef = useRef<Pending>(null);
  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);
  // The in-flight request's controller, so stop() (below) can abort it.
  const abortControllerRef = useRef<AbortController | null>(null);
  // False once this component has unmounted, so a `done` event that (in some
  // unlikely race) still gets processed afterwards can't call `router.replace`
  // on a router instance that no longer belongs to the visible page — see the
  // unmount effect right below for why that's a real risk here, not a
  // theoretical one.
  const mountedRef = useRef(true);

  // Abort the turn when the chat unmounts — navigating to another chat, into
  // a project, or out of the app entirely.
  //
  // stop() was the only thing that ever aborted, i.e. only a deliberate click.
  // Leaving mid-reply left the fetch running: the provider kept generating
  // tokens for a UI that no longer existed, and those tokens are billed. On
  // the server's own key that is spend for output nobody will ever read,
  // which is precisely the thing this product sells the opposite of. The
  // stream loop also kept calling setPending on a dead component, holding its
  // whole closure — transcript, refs, detached DOM — alive until the model
  // finished on its own.
  //
  // The abort lands in send()'s AbortError branch, whose setState calls are
  // no-ops after unmount. The route persists whatever text had streamed so
  // far, so a turn cut short this way still shows up in the reloaded chat.
  useEffect(() => {
    // React strict mode (in the dev server and so in the browser tests) cleans an effect up once after the first mount and starts it
    // again; without this reset the instance would stay "unmounted" forever and the first turn would never navigate to /chats/[id].
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // eslint-disable-next-line react-hooks/exhaustive-deps -- intended: the controller that is current ON leaving gets aborted (runChatTurn swaps it per turn), and it is an AbortController, never a DOM node. The rule can't see the assignment since it lives in run-chat-turn.ts.
      abortControllerRef.current?.abort();
    };
  }, []);

  // Busy covers both halves of a turn: the request itself, and the stretch
  // afterwards where the text is still being written out. The composer stays
  // in "stop" mode for both, so a reply can't be interrupted by a new one
  // halfway through appearing.
  const busy = loading || pending !== null;

  // The real row id of the question just answered, as soon as the route sends it in the `done` event. `commitReply` reads it here
  // instead of inventing a new `randomId()`: otherwise "Regenerate"/"Edit" would send an id on the next turn that never existed in the
  // database, `dropReplacedReply`/`dropSupersededMessages` would find nothing, and the old reply would stay next to the new one. Stays
  // null (so commitReply falls back to randomId()) if no `done` ever arrived (abort, dropped connection): there is no real id to learn
  // there anyway.
  const pendingAssistantIdRef = useRef<string | null>(null);
  // `done` reports the reply as incomplete: set at `done` like the id, read at the commit.
  const pendingTruncatedRef = useRef(false);

  // Turn the in-flight reply into a real message. Idempotent via pendingRef:
  // the reveal's own callback and a stop() click can both reach here for the
  // same reply, and the second one must not append it twice. The text comes in
  // as an argument rather than off the ref, since child effects run before the
  // parent's ref-sync effect and the ref can be one commit stale.
  const commitReply = useCallback((text: string, celebrate = true) => {
    if (pendingRef.current === null) return;
    pendingRef.current = null;
    dispatch({ type: "pendingCleared" });
    if (!text.trim()) return;
    const id = pendingAssistantIdRef.current ?? randomId();
    pendingAssistantIdRef.current = null;
    const truncated = pendingTruncatedRef.current;
    pendingTruncatedRef.current = false;
    dispatch({
      type: "replyCommitted",
      message: { id, role: "assistant", content: text, ...(truncated ? { truncated } : {}) },
      // A cut-off reply is not "done, ready to go".
      celebrate: celebrate && !truncated,
    });
  }, []);

  function stop() {
    abortControllerRef.current?.abort();
    // The request may already be done and only the writing still running (the
    // stop button stays up for that too). Nothing left to abort in that case,
    // so show the rest at once instead. No celebration: the user cut it short.
    const p = pendingRef.current;
    if (p?.complete) commitReply(p.text, false);
  }

  // Resolves with the reply text once the stream closes, or null if the turn
  // failed outright. Typed callers (the composer) ignore it; voice mode needs
  // it, because it has to read the answer aloud and the reply otherwise only
  // exists inside `pending` until the on-screen reveal finishes writing it.
  async function send(textArg?: string): Promise<string | null> {
    const text = (textArg ?? input).trim();
    if (!text || busy) return null;
    // Files still being scaled down would otherwise silently stay behind: the message would go out without them. The send button is off
    // at that moment, this catches Enter.
    const useDrafts = textArg === undefined;
    if (useDrafts && attachments.pending > 0) return null;
    // A spoken message (textArg) doesn't take the composer's attachments along: it isn't visible at that moment, it would be an
    // attachment the user doesn't see.
    const drafts = useDrafts ? attachments.items : [];
    const next: Msg[] = [
      ...messages,
      {
        id: randomId(),
        role: "user",
        content: text,
        ...(drafts.length > 0 ? { attachments: drafts.map(viewOf) } : {}),
      },
    ];
    setInput("");
    clearAttachNotice();
    if (drafts.length > 0) attachments.clear();
    return run(next, text, undefined, undefined, { uploads: drafts });
  }

  /**
   * Produce the same reply again.
   *
   * Cuts the last assistant reply off the history and sends the rest again: the question stays, it is only answered anew.
   * `replaceMessageId` tells the route two things: do NOT store the question a second time (it is already in the database), and only
   * remove the old reply once the new one is safely there.
   */
  async function regenerate(): Promise<string | null> {
    if (busy) return null;
    const lastAssistant = messages.map((m) => m.role).lastIndexOf("assistant");
    if (lastAssistant === -1) return null;
    const base = messages.slice(0, lastAssistant);
    // Without a preceding question there would be nothing to regenerate, and the route requires the history to end with a user message
    // anyway.
    if (base.length === 0 || base[base.length - 1].role !== "user") return null;
    return run(base, base[base.length - 1].content, messages[lastAssistant].id);
  }

  /**
   * Change an own question and answer anew from there.
   *
   * Editing in the chat always means "from here anew": everything after the changed question referred to a question that no longer
   * exists as it was. The old rows therefore go with it, but only once the new turn is in place, so a failed provider call deletes no
   * history.
   */
  async function editMessage(id: string, nextText: string): Promise<string | null> {
    const text = nextText.trim();
    if (!text || busy) return null;
    const index = messages.findIndex((m) => m.id === id);
    if (index === -1 || messages[index].role !== "user") return null;
    if (text === messages[index].content) return null;

    const base = messages.slice(0, index);
    // Only the text is edited, the files stay on the message. They are not uploaded again: the server moves them to the new version
    // after the successful turn (inheritAttachmentsFrom).
    const kept = messages[index].attachments ?? [];
    const edited: Msg = {
      id: randomId(),
      role: "user",
      content: text,
      ...(kept.length > 0 ? { attachments: kept } : {}),
    };
    const superseded = messages.slice(index).map((m) => m.id);
    return run([...base, edited], text, undefined, superseded, {
      inheritFrom: kept.length > 0 ? messages[index].id : undefined,
    });
  }

  // The common core of send, regenerate and edit is in run-chat-turn.ts. Here it gets exactly the values of this render (the same ones
  // the function saw as a closure before).
  function run(
    next: Msg[],
    text: string,
    replaceMessageId?: string,
    supersededMessageIds?: string[],
    attach?: { uploads?: DraftAttachment[]; inheritFrom?: string }
  ): Promise<string | null> {
    return runChatTurn(
      {
        snapshot: { messages, conversationId, projectId, initialConversationId, fromPromptId },
        t,
        router,
        refs: {
          mounted: mountedRef,
          pending: pendingRef,
          pendingAssistantId: pendingAssistantIdRef,
          pendingTruncated: pendingTruncatedRef,
          abortController: abortControllerRef,
        },
        dispatch,
        commitReply,
        restoreAttachments: (uploads) => attachments.restore(uploads),
      },
      next,
      text,
      replaceMessageId,
      supersededMessageIds,
      attach
    );
  }

  // The latest assistant reply is the current result, in the refine loop
  // every turn returns the updated, finished version, so "newest assistant
  // message" is always the thing to read. It gets promoted to a first-class
  // result panel; earlier turns stay a light conversation thread above it.
  const lastAssistantIndex = messages.reduce(
    (acc, m, i) => (m.role === "assistant" ? i : acc),
    -1
  );

  return {
    messages,
    /** The chat's id as soon as the first turn has created it; saving records it on the prompt. */
    conversationId,
    input,
    setInput,
    loading,
    busy,
    error: state.error,
    retryAfter: state.retryAfter,
    keyRequired: state.keyRequired,
    keyNoticeReason: state.keyNoticeReason,
    freePromptsLeft: state.freePromptsLeft,
    consentRequired: state.consentRequired,
    dismissConsentNotice: () => dispatch({ type: "consentNoticeDismissed" }),
    // After connecting, the key notice disappears at once. The state starts from the server check and is otherwise only set by a 403; a
    // new prop wouldn't arrive after router.refresh().
    dismissKeyNotice: () => dispatch({ type: "keyNoticeDismissed" }),
    persistWarning: state.persistWarning,
    pending,
    retrying: state.retrying,
    justFinished: state.justFinished,
    lastAssistantIndex,
    send,
    stop,
    regenerate,
    editMessage,
    commitReply,
  };
}
