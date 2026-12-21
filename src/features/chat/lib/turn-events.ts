import type { Dispatch } from "react";
import { StreamProtocolError } from "@/features/chat/lib/chat-wire";
import { rememberTruncated } from "@/features/chat/lib/truncated-replies";
import type { TurnAction } from "@/features/chat/lib/turn-state";
import type { ChatStreamEvent } from "@/shared/lib/chat-stream";

// The events of the reply stream (shared/lib/chat-stream.ts) and what they do to a turn's state, one small handler per event.
// Without React hooks, so it runs in Node (turn-events.test.ts).

type Ref<T> = { current: T };

export type TurnEventDeps = {
  dispatch: Dispatch<TurnAction>;
  /** `router.refresh()` and `router.replace()` of the Next router. */
  router: { refresh: () => void; replace: (href: string, options: { scroll: boolean }) => void };
  /** False as soon as the chat is unmounted: then nothing may navigate any more. */
  mounted: Ref<boolean>;
  /** The reply's real row id as soon as `done` names it; commitReply reads it. */
  pendingAssistantId: Ref<string | null>;
  /** `done` reports the reply as incomplete; commitReply reads it. */
  pendingTruncated: Ref<boolean>;
  /** The conversation at the start of this turn, the chat's `initialConversationId` and its project. */
  conversationId: string | undefined;
  initialConversationId: string | undefined;
  projectId: string | undefined;
  /** The question just appended optimistically, or null when regenerating. */
  optimisticUserMessageId: string | null;
  /** The text of the warning when the reply couldn't be stored. */
  persistFailedMessage: string;
};

/**
 * A turn's handler. `handle` applies an event, `text` is the reply text that has arrived so far (also for the abort branch that
 * needs it). A local string instead of reading `pending` back: a setState doesn't take effect at once, and the loop needs the exact
 * state on every pass. `settled` says whether the route finished the turn (`done` or `error`); a stream that ends with neither is no
 * finished turn (#416).
 */
export function createTurnEventHandler(deps: TurnEventDeps) {
  const { dispatch } = deps;
  let accumulated = "";
  let settled = false;
  // Own variable instead of the conversationId state as a guard: a setState doesn't take effect at once, `done` would otherwise still
  // see the old value and trigger router.refresh() a second time.
  let adoptedId: string | null = null;
  // Decided once at the start of the turn: conversationId changes within a turn only through adopt itself, and that already catches
  // repeated calls via adoptedId.
  const isFirstTurn = !deps.conversationId && !deps.initialConversationId;

  function adopt(id: string) {
    if (adoptedId === id) return;
    adoptedId = id;
    // The route names the conversation at the first stored turn; holding on to it lets every further turn attach to the same stored
    // chat, and the sidebar and project chat list pick it up.
    if (!deps.conversationId) deps.router.refresh();
    dispatch({ type: "conversationAdopted", id });
  }

  // The conversation arrives BEFORE the first word. Deliberately NOT navigating here: /chats/new and /chats/[id] are two route
  // segments, each with its own server component, navigation would swap the running chat instance, and its cleanup would abort the
  // stream before a word is there. Only `done` navigates, AFTER completeTurn has written the reply: a remount then loses nothing.
  function onMeta(data: Extract<ChatStreamEvent, { event: "meta" }>["data"]) {
    if (data.conversationId) adopt(data.conversationId);
    // Swap the question for its real row id long before the reply starts to stream. Otherwise it would keep its invented id, and a later
    // edit would have the problem "Regenerate" had before the fix.
    if (data.userMessageId && deps.optimisticUserMessageId) {
      dispatch({ type: "userMessageIdReplaced", from: deps.optimisticUserMessageId, to: data.userMessageId });
    }
  }

  function onDone(data: Extract<ChatStreamEvent, { event: "done" }>["data"]) {
    const { conversationId: newId, assistantMessageId, persistError, freePromptsLeft, truncated } = data;
    if (freePromptsLeft !== undefined) dispatch({ type: "freePromptsUpdated", left: freePromptsLeft });
    // commitReply reads this id instead of inventing its own. Only set if the reply is also in the database, otherwise there would be an
    // id dropReplacedReply never finds.
    if (assistantMessageId && !persistError) deps.pendingAssistantId.current = assistantMessageId;
    if (truncated) {
      deps.pendingTruncated.current = true;
      // Before the navigation below: the rebuilt chat shows the notice again.
      if (assistantMessageId) rememberTruncated(assistantMessageId);
    }
    // No more text comes; writing catches up and commits the message from its own callback.
    dispatch({ type: "completed", text: accumulated });
    // Normally already handled by `meta`, stays as a fallback for a missed event.
    if (newId) adopt(newId);
    if (persistError) {
      // No router.replace: completeTurn failed exactly here, the database has only the question. A remount would load the messages
      // without a reply and lose it at once instead of "at the next reload".
      dispatch({ type: "persistWarned", message: deps.persistFailedMessage });
    } else if (isFirstTurn && newId && deps.mounted.current) {
      deps.router.replace(
        deps.projectId ? `/projects/${deps.projectId}/chats/${newId}` : `/chats/${newId}`,
        { scroll: false }
      );
    }
  }

  function handle(event: ChatStreamEvent) {
    switch (event.event) {
      case "meta":
        return onMeta(event.data);
      case "status":
        if (event.data.phase === "retrying") dispatch({ type: "retrying" });
        return;
      case "delta":
        accumulated += event.data.text;
        return dispatch({ type: "delta", text: accumulated });
      case "error":
        settled = true;
        throw new StreamProtocolError(event.data.detail);
      case "done":
        settled = true;
        return onDone(event.data);
    }
  }

  return { handle, text: () => accumulated, settled: () => settled };
}
