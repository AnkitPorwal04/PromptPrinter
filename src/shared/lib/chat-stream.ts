import * as z from "@/shared/lib/zod";

// The contract of the reply stream of POST /api/chat: the five events and their payload, in one place. The server
// (api/chat/reply-stream.ts via server/http/sse-writer.ts) sends only payloads of this shape, the browser (features/chat/hooks)
// reads them with parseChatStreamEvent, and the planned terminal client reads the same file. The wire format is
// `event: <name>\ndata: <JSON>\n\n`, own framing (not the provider's SSE dialect, which server/llm/http.ts reads).
//
// Order of a turn:
//   meta    exactly one, first. The conversation is already fixed before the first word. `userMessageId` is missing when
//           regenerating, where no question is written. The client uses it to swap its optimistic ID for the real row ID at once.
//           It deliberately does NOT navigate on this event: /chats/new and /chats/[id] are two route segments, an immediate
//           navigation would abort the running chat instance and with it the stream itself.
//   status  none to several, only BEFORE the first delta: an attempt failed on something transient (503, broken connection, rate
//           limit), the next begins at once (llm-retry.ts). The client shows "takes a little longer", otherwise nothing changes.
//   delta   none to several, as long as text arrives.
//   done    exactly one, on success. `assistantMessageId` is the real row ID of the stored reply and missing with `persistError`,
//           because nothing was stored then. `persistError` is a stable CODE ("persist_failed"), never a message: it would
//           otherwise carry the database's schema text to the browser. `truncated` stands only on a reply that is not finished
//           (server/llm/finish.ts): cut off at the output limit or ended without completion by the provider. It is stored like
//           any other, the client says so on the reply.
//   error   exactly one, on a failure, instead of done. `detail` is a finished text in the app's language that gives nothing away.
//           A content filter and a provider error in the middle of the stream also end this way.
//
// Older clients ignore events they don't know, and unknown fields (zod strips them when reading): new events and fields are
// backward compatible, a renamed or removed field is not.

export const chatStreamSchemas = {
  meta: z.object({
    conversationId: z.string(),
    userMessageId: z.string().optional(),
  }),
  status: z.object({
    /** "retrying" is the only known phase; an unknown one mustn't break an older client. */
    phase: z.string(),
    attempt: z.number(),
    maxAttempts: z.number(),
  }),
  delta: z.object({ text: z.string() }),
  done: z.object({
    // A string, not a fixed list: a new value from the server shouldn't break an older browser.
    mode: z.string(),
    conversationId: z.string(),
    assistantMessageId: z.string().optional(),
    persistError: z.string().optional(),
    /** Only in the free allowance (server/free-trial.ts): how many free prompts remain after this turn. */
    freePromptsLeft: z.number().int().min(0).optional(),
    /** Only when the reply is not finished (see above). */
    truncated: z.boolean().optional(),
  }),
  error: z.object({ detail: z.string() }),
};

// The reader is more lenient than the sender: the server always sends all fields from above, but a reader relies only on what it
// needs (delta.text, error.detail, status.phase). If a context field is missing (the conversation ID in done is only a fallback for
// a missed meta), that is no protocol error. Wrong TYPES of a field are one.
const chatStreamReaders = {
  meta: chatStreamSchemas.meta.partial(),
  status: chatStreamSchemas.status.partial().required({ phase: true }),
  delta: chatStreamSchemas.delta,
  done: chatStreamSchemas.done.partial(),
  error: chatStreamSchemas.error,
};

export type ChatStreamEventName = keyof typeof chatStreamSchemas;

/** An event's payload as the server sends it (all fields from above). */
export type ChatStreamPayloads = { [E in ChatStreamEventName]: z.infer<(typeof chatStreamSchemas)[E]> };

/** A read event, distinguished by name. */
export type ChatStreamEvent = {
  [E in ChatStreamEventName]: { event: E; data: z.infer<(typeof chatStreamReaders)[E]> };
}[ChatStreamEventName];

export type ParsedChatStreamEvent =
  | { kind: "event"; value: ChatStreamEvent }
  /** An event this client doesn't know: ignore. */
  | { kind: "unknown"; event: string }
  /** A known event with a broken payload (no JSON or wrong shape): a protocol error. */
  | { kind: "invalid"; event: ChatStreamEventName };

function isKnownEvent(event: string): event is ChatStreamEventName {
  return Object.hasOwn(chatStreamSchemas, event);
}

/** Reads an event of the stream. Never throws: unknown is `unknown`, broken `invalid`. */
export function parseChatStreamEvent(event: string, data: string): ParsedChatStreamEvent {
  if (!isKnownEvent(event)) return { kind: "unknown", event };
  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    return { kind: "invalid", event };
  }
  const parsed = chatStreamReaders[event].safeParse(json);
  if (!parsed.success) return { kind: "invalid", event };
  return { kind: "event", value: { event, data: parsed.data } as ChatStreamEvent };
}
