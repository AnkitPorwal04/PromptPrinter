import { StreamProtocolError, toWire, type Msg } from "@/features/chat/lib/chat-wire";
import type { DraftAttachment } from "@/features/chat/lib/prepare-attachment";
import { MAX_TRANSCRIPT_MESSAGES } from "@/shared/lib/chat-limits";

// What happens in a chat turn before and after the stream, without React: build the request, read a rejected request, assign an
// error to a class. runChatTurn composes the flow from these.

/**
 * The body of POST /api/chat. `next` stays complete for display; only the newest messages go over the wire. The route only passes
 * the last 12 to the model anyway and cuts anything longer itself; sending the whole history was pure load: a long chat sent hundreds
 * of KB per turn so the server could throw most of it away. Only the NEW message carries files (toWire).
 */
export function buildChatBody(args: {
  next: Msg[];
  conversationId: string | undefined;
  projectId: string | undefined;
  /** The saved prompt from "Use as starting point"; goes along only while the chat has no id yet. */
  fromPromptId?: string;
  replaceMessageId?: string;
  supersededMessageIds?: string[];
  attach?: { uploads?: DraftAttachment[]; inheritFrom?: string };
}) {
  const { next, attach } = args;
  const windowed = next.length > MAX_TRANSCRIPT_MESSAGES ? next.slice(-MAX_TRANSCRIPT_MESSAGES) : next;
  return {
    conversationId: args.conversationId,
    projectId: args.projectId,
    ...(args.fromPromptId && !args.conversationId ? { fromPromptId: args.fromPromptId } : {}),
    messages: windowed.map((m, i) => toWire(m, i === windowed.length - 1 ? attach?.uploads : undefined)),
    // Set only when regenerating. The route reads two things from it: don't store the question a second time, and only remove the old
    // reply once the new one is safely there.
    ...(args.replaceMessageId ? { replaceMessageId: args.replaceMessageId } : {}),
    ...(args.supersededMessageIds?.length ? { supersededMessageIds: args.supersededMessageIds } : {}),
    ...(attach?.inheritFrom ? { inheritAttachmentsFrom: attach.inheritFrom } : {}),
  };
}

/** The route rejected the request itself (no stream), with its machine-readable kind and waiting time. */
export class TurnHttpError extends Error {
  constructor(
    message: string,
    /** Seconds until the next allowed attempt (429); shows the user when it works again. */
    readonly retryAfter: number | null,
    /** The kind of error (api-problem), so that for example a 403 byokRequired gets its own path. */
    readonly kind: string | null
  ) {
    super(message);
  }
}

/** Reads the rejection of a request (not ok) into a TurnHttpError. */
export async function readHttpFailure(res: Response, fallbackMessage: string): Promise<TurnHttpError> {
  const json = await res.json().catch(() => ({}) as Record<string, unknown>);
  return new TurnHttpError(
    (json.detail as string | undefined) ?? fallbackMessage,
    typeof json.retryAfter === "number" ? json.retryAfter : null,
    typeof json.kind === "string" ? json.kind : null
  );
}

/**
 * The stream ended without `done` and without `error`: the connection closed before the route could finish the turn (platform time
 * limit, a proxy). For classification the same as a connection that breaks by itself; the message is for the case without text (#416).
 */
export class TurnUnfinishedError extends Error {}

/** How a turn ended when it didn't reach `done`. */
export type TurnOutcome =
  /** The user stopped: the text so far stays as the reply. */
  | { kind: "stopped" }
  /** Regenerate, stopped before a word came: there is nothing new, the old reply stays. */
  | { kind: "stoppedBeforeFirstWord" }
  /** The connection broke mid-stream or closed without completion after text had arrived. */
  | { kind: "connectionDropped" }
  | {
      kind: "failed";
      /** The kind of the route's rejection; null for anything else. */
      failure: string | null;
      retryAfter: number | null;
      error: unknown;
    };

/**
 * Classifies a turn's error. The user's abort (AbortError) is no error. Beyond that it distinguishes a connection that broke by
 * itself or closed without completion (TurnUnfinishedError; after text arrived: it lost nothing, the route may save the partial text
 * itself, so a warning rather than an error is shown) from an error the route reports itself (StreamProtocolError) or one that
 * occurs before the first word.
 */
export function classifyTurnError(
  error: unknown,
  accumulated: string,
  replaceMessageId: string | undefined
): TurnOutcome {
  if (error instanceof DOMException && error.name === "AbortError") {
    return replaceMessageId && !accumulated.trim() ? { kind: "stoppedBeforeFirstWord" } : { kind: "stopped" };
  }
  if (!(error instanceof StreamProtocolError) && accumulated.trim().length > 0) {
    return { kind: "connectionDropped" };
  }
  const http = error instanceof TurnHttpError ? error : null;
  return { kind: "failed", failure: http?.kind ?? null, retryAfter: http?.retryAfter ?? null, error };
}
