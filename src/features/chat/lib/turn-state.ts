import type { Msg } from "@/features/chat/lib/chat-wire";

// A chat turn's state as a reducer. runChatTurn reports events ("started", "delta", "failed", …), and what follows from them for the
// interface is in one place and runs without React (turn-state.test.ts).

export type Pending = { text: string; complete: boolean } | null;

export type TurnState = {
  /** The history on screen; only the newest messages go over the wire. */
  messages: Msg[];
  input: string;
  conversationId: string | undefined;
  /** The request is running. A finished turn whose text is still being written holds `pending`. */
  loading: boolean;
  error: string | null;
  /** Seconds until the next allowed attempt, straight from the route's `retryAfter`; otherwise null. */
  retryAfter: number | null;
  /**
   * The route answered but couldn't store the reply (or the connection broke afterwards): the reply is there, after a reload it would
   * be gone. Different from `error` (no reply), because it doesn't stop the user from continuing, it only warns.
   */
  persistWarning: string | null;
  /**
   * The reply currently arriving by stream (raw, collected text) and whether the stream is closed. It does NOT become a message at
   * `done`: ChatStreamingReply writes the text at a readable pace and calls back afterwards, only then does the turn become a real
   * message.
   */
  pending: Pending;
  /** The server reports something transient and is already on the next attempt. Only before the first word. */
  retrying: boolean;
  /** From the fully written reply until the next turn; controls the completion marker. */
  justFinished: boolean;
  /** Comes from the server check and is set by a 403 byokRequired (for example key deleted in another tab). */
  keyRequired: boolean;
  /** Server key without consent to the transfer to Z.ai: comes only from the 403 consentRequired. */
  consentRequired: boolean;
  /** Why the key notice stands, when there is more to say (free allowance used up today); otherwise null. */
  keyNoticeReason: string | null;
  /** Free prompts the account still has (server/free-trial.ts); null outside the free allowance. */
  freePromptsLeft: number | null;
};

/** What stands on screen after a failed turn. */
export type FailurePresentation =
  | { kind: "keyRequired"; reason?: string }
  | { kind: "consentRequired" }
  | { kind: "error"; message: string; retryAfter: number | null };

export type TurnAction =
  | { type: "inputChanged"; value: string }
  | { type: "keyNoticeDismissed" }
  | { type: "consentNoticeDismissed" }
  /** A turn begins: `next` is the history as it should look after the turn. */
  | { type: "started"; next: Msg[] }
  | { type: "conversationAdopted"; id: string }
  /** The optimistically appended question gets its real row id. */
  | { type: "userMessageIdReplaced"; from: string; to: string }
  | { type: "retrying" }
  /** `done` names the free allowance's new state. At 0 the key notice appears at once. */
  | { type: "freePromptsUpdated"; left: number }
  /** New text has arrived; `text` is the entire text so far. */
  | { type: "delta"; text: string }
  /** The stream is closed, no more text comes: writing catches up and commits itself. */
  | { type: "completed"; text: string }
  | { type: "persistWarned"; message: string }
  | { type: "pendingCleared" }
  | { type: "replyCommitted"; message: Msg; celebrate: boolean }
  /** Stopped before a word came, when regenerating: the old reply is back. */
  | { type: "reverted"; messages: Msg[] }
  /** Failed: the history before the turn comes back, the input into the field, plus the message. */
  | { type: "failed"; before: Msg[]; input: string; presentation: FailurePresentation }
  /** The request is over, either way. */
  | { type: "finished" };

export function initialTurnState(args: {
  messages?: Msg[];
  /** What is already in the input at loading ("Use as starting point"); it is sent only on request. */
  input?: string;
  conversationId?: string;
  needsKey: boolean;
  freePromptsLeft?: number | null;
}): TurnState {
  return {
    messages: args.messages ?? [],
    input: args.input ?? "",
    conversationId: args.conversationId,
    loading: false,
    error: null,
    retryAfter: null,
    persistWarning: null,
    pending: null,
    retrying: false,
    // A freshly loaded chat doesn't celebrate: the marker applies to a reply one has just seen arrive.
    justFinished: false,
    keyRequired: args.needsKey,
    consentRequired: false,
    keyNoticeReason: null,
    freePromptsLeft: args.freePromptsLeft ?? null,
  };
}

type Reducers = { [A in TurnAction as A["type"]]: (state: TurnState, action: A) => TurnState };

const reducers: Reducers = {
  inputChanged: (s, a) => ({ ...s, input: a.value }),
  keyNoticeDismissed: (s) => ({ ...s, keyRequired: false, keyNoticeReason: null, freePromptsLeft: null }),
  consentNoticeDismissed: (s) => ({ ...s, consentRequired: false }),
  started: (s, a) => ({
    ...s,
    messages: a.next,
    error: null,
    retryAfter: null,
    persistWarning: null,
    pending: null,
    justFinished: false,
    retrying: false,
    loading: true,
  }),
  conversationAdopted: (s, a) => ({ ...s, conversationId: a.id }),
  userMessageIdReplaced: (s, a) => ({
    ...s,
    messages: s.messages.map((m) => (m.id === a.from ? { ...m, id: a.to } : m)),
  }),
  retrying: (s) => ({ ...s, retrying: true }),
  freePromptsUpdated: (s, a) => ({ ...s, freePromptsLeft: a.left, keyRequired: a.left <= 0 ? true : s.keyRequired }),
  delta: (s, a) => ({ ...s, retrying: false, pending: { text: a.text, complete: false } }),
  completed: (s, a) => ({ ...s, pending: { text: a.text, complete: true } }),
  persistWarned: (s, a) => ({ ...s, persistWarning: a.message }),
  pendingCleared: (s) => ({ ...s, pending: null }),
  replyCommitted: (s, a) => ({
    ...s,
    messages: [...s.messages, a.message],
    justFinished: a.celebrate ? true : s.justFinished,
  }),
  reverted: (s, a) => ({ ...s, pending: null, messages: a.messages }),
  failed: (s, a) => ({
    ...s,
    pending: null,
    messages: a.before,
    input: a.input,
    ...failureFlags(a.presentation),
  }),
  finished: (s) => ({ ...s, loading: false, retrying: false }),
};

function failureFlags(p: FailurePresentation): Partial<TurnState> {
  if (p.kind === "keyRequired") return { keyRequired: true, keyNoticeReason: p.reason ?? null, freePromptsLeft: null };
  if (p.kind === "consentRequired") return { consentRequired: true };
  return { error: p.message, retryAfter: p.retryAfter };
}

export function turnReducer(state: TurnState, action: TurnAction): TurnState {
  return (reducers[action.type] as (s: TurnState, a: TurnAction) => TurnState)(state, action);
}
