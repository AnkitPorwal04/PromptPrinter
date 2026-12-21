"use client";

import "client-only";

import type { Dispatch, MutableRefObject } from "react";
import type { useRouter } from "next/navigation";
import { StreamProtocolError, type Msg } from "@/features/chat/lib/chat-wire";
import type { DraftAttachment } from "@/features/chat/lib/prepare-attachment";
import { parseSseEvents } from "@/features/chat/lib/sse-stream";
import { createTurnEventHandler } from "@/features/chat/lib/turn-events";
import {
  buildChatBody,
  classifyTurnError,
  readHttpFailure,
  TurnUnfinishedError,
  type TurnOutcome,
} from "@/features/chat/lib/turn-outcome";
import type { Pending, TurnAction } from "@/features/chat/lib/turn-state";
import { parseChatStreamEvent } from "@/shared/lib/chat-stream";
import type { useT } from "@/shared/i18n/provider";

// A chat turn's request: send, read the stream, clean up on an error. State goes to the reducer as events (turn-state.ts), building
// the request and classifying an error are in turn-outcome.ts, the effect of the stream events in turn-events.ts. What stays here is
// the flow.

export type TurnRefs = {
  mounted: MutableRefObject<boolean>;
  pending: MutableRefObject<Pending>;
  pendingAssistantId: MutableRefObject<string | null>;
  pendingTruncated: MutableRefObject<boolean>;
  abortController: MutableRefObject<AbortController | null>;
};

export type ChatTurnContext = {
  /** The state at the start of the turn: on an error `messages` comes back. */
  snapshot: {
    messages: Msg[];
    conversationId: string | undefined;
    projectId: string | undefined;
    initialConversationId: string | undefined;
    /** The saved prompt from "Use as starting point", only for the first turn. */
    fromPromptId?: string;
  };
  t: ReturnType<typeof useT>;
  router: ReturnType<typeof useRouter>;
  refs: TurnRefs;
  dispatch: Dispatch<TurnAction>;
  commitReply: (text: string, celebrate?: boolean) => void;
  /** Returns the files of a failed turn to the composer. */
  restoreAttachments: (uploads: DraftAttachment[]) => void;
};

type TurnAttach = { uploads?: DraftAttachment[]; inheritFrom?: string };

/**
 * The common core of send, regenerate and edit. Returns the reply text as soon as the stream is closed, or null if the turn failed
 * completely. The composer ignores it, voice mode needs it: it has to read aloud the reply that otherwise stands only in `pending`
 * until writing has caught up.
 */
export async function runChatTurn(
  ctx: ChatTurnContext,
  next: Msg[],
  text: string,
  replaceMessageId?: string,
  supersededMessageIds?: string[],
  attach?: TurnAttach
): Promise<string | null> {
  const { snapshot, refs, dispatch, t } = ctx;
  dispatch({ type: "started", next });
  refs.pending.current = null;
  refs.pendingAssistantId.current = null;
  refs.pendingTruncated.current = false;
  const controller = new AbortController();
  refs.abortController.current = controller;

  const events = createTurnEventHandler({
    dispatch,
    router: ctx.router,
    mounted: refs.mounted,
    pendingAssistantId: refs.pendingAssistantId,
    pendingTruncated: refs.pendingTruncated,
    conversationId: snapshot.conversationId,
    initialConversationId: snapshot.initialConversationId,
    projectId: snapshot.projectId,
    // The question just appended optimistically, only for send()/editMessage(). regenerate() appends nothing (`next` ends on an
    // existing question, replaceMessageId is set, openTurn writes no new one): the same case at both ends of the wire.
    optimisticUserMessageId: replaceMessageId ? null : (next.at(-1)?.id ?? null),
    persistFailedMessage: t.chat.persistFailed,
  });

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        buildChatBody({
          next,
          conversationId: snapshot.conversationId,
          projectId: snapshot.projectId,
          fromPromptId: snapshot.fromPromptId,
          replaceMessageId,
          supersededMessageIds,
          attach,
        })
      ),
      signal: controller.signal,
    });
    if (!res.ok) throw await readHttpFailure(res, t.chat.failed);
    if (!res.body) throw new Error(t.chat.noResponse);

    for await (const raw of parseSseEvents(res.body)) {
      const parsed = parseChatStreamEvent(raw.event, raw.data);
      // An event this client doesn't know (newer server version): ignore.
      if (parsed.kind === "unknown") continue;
      // A broken payload is a protocol error, not a dropped connection: classifyTurnError files the StreamProtocolError as "failed",
      // settleTurn shows no "connection interrupted" warning.
      if (parsed.kind === "invalid") throw new StreamProtocolError(t.chat.streamInvalid);
      events.handle(parsed.value);
    }
    // The stream is closed, but neither `done` nor `error` came: the route didn't finish the turn. Otherwise a text that never finishes
    // would count as a success and `pending` would keep the input locked (#416). The error goes through the same classification as a
    // dropped connection: with text the reply stays and a warning is shown, without text the question returns to the field.
    if (!events.settled()) throw new TurnUnfinishedError(t.chat.streamEnded);
    return events.text();
  } catch (error) {
    const accumulated = events.text();
    return settleTurn(ctx, classifyTurnError(error, accumulated, replaceMessageId), {
      error,
      accumulated,
      before: snapshot.messages,
      text,
      uploads: attach?.uploads,
    });
  } finally {
    // Only the request is over here. A finished reply that is still being written out keeps `busy` through `pending` until it commits.
    dispatch({ type: "finished" });
  }
}

/** Cleans up after a turn that didn't reach `done` and returns the text that counts as the reply (or null). */
function settleTurn(
  ctx: ChatTurnContext,
  outcome: TurnOutcome,
  info: { error: unknown; accumulated: string; before: Msg[]; text: string; uploads?: DraftAttachment[] }
): string | null {
  const { refs, dispatch, commitReply, t } = ctx;
  const { accumulated } = info;
  switch (outcome.kind) {
    case "stoppedBeforeFirstWord":
      // Regenerate, stopped before a word came (#129): there is nothing new, the route keeps the old reply. Putting it back keeps screen
      // and database the same; a reload then shows what it did before.
      refs.pending.current = null;
      refs.pendingAssistantId.current = null;
      dispatch({ type: "reverted", messages: info.before });
      return accumulated;
    case "stopped":
      // Stopped by the user, no error: the text so far stays as the reply (the route saves the same partial text on the server). No
      // celebration for a cut-off reply; a no-op if stop() has already committed it.
      commitReply(accumulated, false);
      return accumulated;
    case "connectionDropped":
      // The connection broke by itself after text had arrived. The route saves what it produced, the reply may already be in the
      // database: throwing away the visible text would lose what is visible without taking back what was saved. Keep it as on a stop, but
      // warn instead of reporting: nothing failed at *sending*, only "done" no longer arrived. `refs.pending` follows the state only after
      // the next render. If the stream ends right after the last word, null still stands there, commitReply would overlook the reply, and
      // `pending` would keep the turn open forever.
      refs.pending.current = { text: accumulated, complete: true };
      commitReply(accumulated, false);
      dispatch({ type: "persistWarned", message: t.chat.connectionDropped });
      return accumulated;
    case "failed":
      refs.pending.current = null;
      // The question returns from the history to the input field, with its files: otherwise it stayed without a reply in the history and
      // the field was empty, and the user lost their input. Two user messages in a row are rejected by BYOK Anthropic anyway (it requires
      // alternating roles), so a network error made every following turn fail.
      if (info.uploads && info.uploads.length > 0) ctx.restoreAttachments(info.uploads);
      dispatch({
        type: "failed",
        before: info.before,
        input: info.text,
        presentation: presentFailure(outcome, info.error, t),
      });
      return null;
  }
}

function presentFailure(
  outcome: Extract<TurnOutcome, { kind: "failed" }>,
  error: unknown,
  t: ChatTurnContext["t"]
) {
  // No banner and no "Resend": a second attempt fails the same way. The key notice names the two ways that work. consentRequired:
  // the server key runs on Z.ai (Singapore) and needs the account's consent first (server/consent.ts); the notice takes it and sends
  // the waiting message right away.
  if (outcome.failure === "byokRequired") return { kind: "keyRequired" } as const;
  // Free allowance empty for today: the same key path, plus the sentence that it continues tomorrow.
  if (outcome.failure === "freeTrialBudget") {
    return { kind: "keyRequired", reason: error instanceof Error ? error.message : undefined } as const;
  }
  if (outcome.failure === "consentRequired") return { kind: "consentRequired" } as const;
  return {
    kind: "error",
    message: error instanceof Error ? error.message : t.common.unknownError,
    retryAfter: outcome.retryAfter,
  } as const;
}
