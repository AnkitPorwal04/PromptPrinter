import {
  chatCompleteStream,
  llmConfig,
  classifyLlmFailure,
  LlmEmptyReplyError,
  type LlmMessage,
} from "@/server/llm";
import { attemptsOf } from "@/server/llm-retry";
import { captureError, logEvent } from "@/shared/lib/observability";
import {
  completeTurn,
  dropReplacedReply,
  dropSupersededMessages,
  rollbackTurn,
  type OpenedTurn,
} from "@/features/chat/lib/chat-persistence";
import { stubReply } from "@/features/chat/lib/chat-stub";
import { adoptAttachments, type ValidatedAttachment } from "@/features/chat/lib/attachment-store";
import { describeLlmFailure } from "@/features/chat/lib/turn-failures";
import { createSseWriter } from "@/server/http/sse-writer";
import type { ChatMessage, ChatRequest } from "@/shared/lib/schemas";
import { extractPrompt } from "@/shared/lib/saved-prompts";
import type { Messages } from "@/shared/i18n/messages/de";
import type { Allowance } from "./allowance";
import type { SupabaseClient } from "./gate";

// Step 7 of POST /api/chat: produce the reply, store it and hand it to the client as an SSE stream. Everything before answers with
// a JSON problem answer on an error, only the reply itself becomes a stream. Here lie the exits AFTER the stream starts: provider
// errors, abort by the user, storing the reply. Which returns the reservations and which keeps them is pinned by route.exits.test.ts.

// Remove the old version AFTER the new one stands. Applies to a complete turn just as to a stopped one with partial text: after a
// stop the screen already shows the new state, without these steps old and new would stand twice in the chat after a reload
// (#129). `withReplacedReply` is false if there is no new reply (stop before the first word): then the old one stays.
async function dropOldVersion(args: {
  supabase: SupabaseClient;
  userId: string;
  conversationId: string;
  input: ChatRequest;
  userMessageId: string | null;
  inheritFrom: string | undefined;
  withReplacedReply: boolean;
}): Promise<void> {
  const { supabase, userId, conversationId, input, userMessageId, inheritFrom, withReplacedReply } = args;
  // When regenerating the old reply falls away NOW, not before: had it been deleted at the start, the user would stand there with
  // neither after a failed provider call.
  if (withReplacedReply && input.replaceMessageId) {
    await dropReplacedReply(supabase, userId, conversationId, input.replaceMessageId);
  }
  // Edited question with attachments: the files move to the new version now, BEFORE the old one is thrown away. The other way round
  // the cascade would delete them with the old row, and dropSupersededMessages would also clear their objects. If moving fails, the
  // old version stays with its attachments: a duplicate entry in the history is harmless, lost files are not.
  let adopted = true;
  if (inheritFrom && userMessageId) {
    try {
      await adoptAttachments({
        userId,
        conversationId,
        fromMessageId: inheritFrom,
        toMessageId: userMessageId,
      });
    } catch (err) {
      adopted = false;
      captureError("chat.attachments_adopt_failed", err, { userId });
    }
  }
  // Edited question: the old version and everything that followed falls away now, for the same reason only here.
  if (adopted && input.supersededMessageIds?.length) {
    await dropSupersededMessages(supabase, userId, conversationId, input.supersededMessageIds);
  }
}

type ReplyStreamArgs = {
  req: Request;
  /** Start of the request (Date.now()), for the turn's overall deadline. */
  requestStartedAt: number;
  supabase: SupabaseClient;
  userId: string;
  m: Messages["api"];
  input: ChatRequest;
  uploads: ValidatedAttachment[];
  opened: OpenedTurn;
  override: Allowance["override"];
  /** The place in the free allowance, or null (own key, admin, single operation). */
  freeTrial?: Allowance["freeTrial"];
  releaseReservations: Allowance["releaseReservations"];
  systemInstruction: string;
  verifiedProjectId: string | null;
  inheritFrom: string | undefined;
  modelWindow: ChatMessage[];
  modelMessages: LlmMessage[];
  attachmentStats: { images: number; files: number };
};

type SseWriter = ReturnType<typeof createSseWriter>;

/** What a turn has produced up to here: also after an error or abort the state up to then counts. */
type ReplyProgress = {
  reply: string;
  mode: "stub" | "generated";
  // The provider on which the turn REALLY ran: on a failover from Z.ai to Gemini (llm-failover.ts) it isn't the one llmConfig()
  // names, and for a cost evaluation in the log that is exactly the difference.
  usedProvider: string | undefined;
  /** The reply isn't finished (cut off at the output limit or without completion). */
  truncated: boolean;
};

/** Produces the reply and sends it piece by piece; `progress` holds the state. Throws on error or abort. */
async function streamReply(args: ReplyStreamArgs, send: SseWriter["send"], progress: ReplyProgress): Promise<void> {
  const { req, input, override, systemInstruction, modelMessages } = args;
  if (!llmConfig() && !override) {
    const lastUser = [...input.messages].reverse().find((m) => m.role === "user");
    progress.reply = stubReply(lastUser?.content ?? "");
    progress.mode = "stub";
    send("delta", { text: progress.reply });
    return;
  }
  progress.mode = "generated";
  for await (const chunk of chatCompleteStream({
    system: systemInstruction,
    messages: modelMessages,
    override: override ?? undefined,
    signal: req.signal,
    requestStartedAt: args.requestStartedAt,
    onRetry: ({ failedAttempt, maxAttempts }) =>
      send("status", { phase: "retrying", attempt: failedAttempt + 1, maxAttempts }),
    onProvider: (provider) => {
      progress.usedProvider = provider;
    },
    onTruncated: () => {
      progress.truncated = true;
    },
  })) {
    progress.reply += chunk;
    send("delta", { text: chunk });
  }
  // Same "empty" bucket as llm.ts's own non-streaming check (this
  // stream-consuming loop can't rely on that one, see chatCompleteStream's
  // own docs), so describeLlmFailure below treats both identically.
  if (!progress.reply.trim()) {
    throw new LlmEmptyReplyError(override?.provider ?? llmConfig()?.provider ?? "provider");
  }
}

// The client stopped generation itself, or closed the tab (not a provider failure): the connection is already gone, so there's no
// "done"/"error" event left to deliver either way. Best-effort save whatever partial reply had already streamed, so stopping early
// doesn't silently lose it on the next reload (the client keeps its own local copy of the same partial text).
// The important part is what does NOT stand here: the question stays in every case, because openTurn wrote it long ago. Without
// partial text the whole turn used to be gone, including the own message.
// With partial text the old version is cleared away as after a complete turn; without it the screen after a stop already shows the
// new state and a reload shows old and new at once (#129). Without partial text there is nothing new when regenerating: the old
// reply stays, the interface restores it (run-chat-turn.ts). When editing, the new question stands (openTurn) and replaces the old
// one either way.
async function finishAborted(args: ReplyStreamArgs, reply: string): Promise<void> {
  const { supabase, userId, input, opened, releaseReservations, verifiedProjectId, inheritFrom } = args;
  const hasReply = reply.trim().length > 0;
  try {
    if (hasReply) {
      await completeTurn(supabase, userId, opened.conversationId, reply);
      // If the prompt was already completely there, it is delivered and counts in the free allowance as in finishCompleted. Otherwise a
      // stop shortly after the code block would let every prompt through without being counted.
      const prompt = args.freeTrial ? extractPrompt(reply) : null;
      if (prompt) await args.freeTrial?.promptDelivered(prompt);
    } else {
      await releaseReservations();
    }
    if (hasReply || input.supersededMessageIds?.length) {
      await dropOldVersion({
        supabase,
        userId,
        conversationId: opened.conversationId,
        input,
        userMessageId: opened.userMessageId,
        inheritFrom,
        withReplacedReply: hasReply,
      });
    }
  } catch (abortErr) {
    captureError("chat.persist_failed", abortErr, {
      userId,
      projectId: verifiedProjectId,
      aborted: true,
    });
  }
}

// The call never produced a (full) reply, so it never actually cost
// anything, release the reservation instead of burning a slot on
// nothing. The status line is already committed at this point (200),
// so a failure mid-stream can only be conveyed as an "error" event,
// not a 502, the client treats the two the same way either way.
async function finishFailed(
  args: ReplyStreamArgs,
  err: unknown,
  send: SseWriter["send"],
  progress: ReplyProgress,
  telemetry: { startedAt: number; promptChars: number }
): Promise<void> {
  const { supabase, userId, m, opened, override, releaseReservations } = args;
  await releaseReservations();
  // And take the question away again: on a provider error the interface rolls it back and restores the input. If the row stayed, it
  // would stand there again after a reload and a chat consisting only of it would hang in the sidebar. This expressly does NOT apply to an abort.
  await rollbackTurn(supabase, userId, opened);
  captureError("chat.turn_failed", err, {
    userId,
    byok: Boolean(override),
    provider: progress.usedProvider,
    latencyMs: Date.now() - telemetry.startedAt,
    promptChars: telemetry.promptChars,
    partialReplyChars: progress.reply.length,
    // How often the provider was asked before giving up. Missing on an error that isn't repeated at all (wrong key).
    attempts: attemptsOf(err),
  });
  send("error", { detail: describeLlmFailure(classifyLlmFailure(err), m) });
}

// Attach the reply to the already opened turn. The conversation and the question stand since openTurn, only the result is missing
// here. Persistence failures are surfaced but never block the reply the user is waiting on.
async function finishCompleted(
  args: ReplyStreamArgs,
  send: SseWriter["send"],
  progress: ReplyProgress,
  telemetry: { startedAt: number; promptChars: number }
): Promise<void> {
  const { supabase, userId, input, uploads, opened, override, verifiedProjectId, inheritFrom, attachmentStats } = args;
  const { reply, mode, usedProvider } = progress;
  const conversationId: string = opened.conversationId;
  // A stable CODE, never the underlying message (Security-Audit finding
  // M-1). This used to carry err.message straight to the browser, i.e.
  // PostgREST/Postgres text naming constraints, columns and policies —
  // free schema disclosure. The client only ever tested this for
  // truthiness to show its own fixed German warning (chat.tsx), so the
  // text was never read by anyone but an attacker. captureError below
  // still gets the original for the logs.
  let persistError: string | null = null;
  // The real row ID of the stored reply: goes to the client in the `done` event, which replaces its optimistic `randomId()` with it.
  // Stays null on a persistError, then there is no row whose ID could be sent along.
  let assistantMessageId: string | null = null;
  try {
    assistantMessageId = await completeTurn(supabase, userId, conversationId, reply);
    await dropOldVersion({
      supabase,
      userId,
      conversationId,
      input,
      userMessageId: opened.userMessageId,
      inheritFrom,
      withReplacedReply: true,
    });
  } catch (err) {
    persistError = "persist_failed";
    captureError("chat.persist_failed", err, { userId, projectId: verifiedProjectId });
  }

  // In the free allowance only a turn with a finished prompt counts; a follow-up question is a turn, but not a prompt.
  let freePromptsLeft: number | undefined;
  if (args.freeTrial) {
    try {
      const prompt = extractPrompt(reply);
      freePromptsLeft = prompt ? await args.freeTrial.promptDelivered(prompt) : await args.freeTrial.promptsLeft();
    } catch (err) {
      captureError("chat.free_trial_count_failed", err, { userId });
    }
  }

  logEvent("chat.turn", {
    userId,
    mode,
    byok: Boolean(override),
    freeTrial: Boolean(args.freeTrial),
    provider: usedProvider,
    inProject: Boolean(verifiedProjectId),
    turns: input.messages.length,
    // Only counters, never names or contents (observability.ts).
    attachmentsAdded: uploads.length,
    attachmentImages: attachmentStats.images,
    promptChars: telemetry.promptChars,
    replyChars: reply.length,
    latencyMs: Date.now() - telemetry.startedAt,
    persisted: !persistError,
    truncated: progress.truncated,
  });

  send("done", {
    mode,
    conversationId,
    ...(assistantMessageId ? { assistantMessageId } : {}),
    ...(persistError ? { persistError } : {}),
    ...(freePromptsLeft === undefined ? {} : { freePromptsLeft }),
    ...(progress.truncated ? { truncated: true } : {}),
  });
}

export function replyStream(args: ReplyStreamArgs): ReadableStream<Uint8Array> {
  const { req, override, opened, systemInstruction, modelWindow, modelMessages } = args;
  // 7. Produce the reply and store it, as a stream to the client, instead of one opaque round: everything before (check, free
  //    allowance, hourly limit, system prompt) keeps answering with a JSON problem answer on an error, only the reply itself becomes
  //    an SSE stream. Which events there are (meta, status, delta, done, error), in which order and with which payload stands in
  //    shared/lib/chat-stream.ts; `send` accepts only these shapes.
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const { send, closeQuietly } = createSseWriter(controller);

      // First, before the first token: the client thus knows the conversation before anything can go wrong.
      send("meta", {
        conversationId: opened.conversationId,
        ...(opened.userMessageId ? { userMessageId: opened.userMessageId } : {}),
      });

      // Cost/latency telemetry. Character counts stand in for
      // tokens: the streaming path never sees the provider's own usage numbers
      // (they arrive in a final chunk the shared SSE reader doesn't surface),
      // and ~4 chars per token is close enough to spot a trend or a spike.
      // Never the text itself, see observability.ts.
      const telemetry = {
        startedAt: Date.now(),
        promptChars:
          systemInstruction.length +
          (modelMessages.length > 0 ? modelMessages : modelWindow).reduce(
            (sum, m) => sum + m.content.length,
            0
          ),
      };

      const progress: ReplyProgress = {
        reply: "",
        mode: "generated",
        usedProvider: override?.provider ?? llmConfig()?.provider,
        truncated: false,
      };
      try {
        await streamReply(args, send, progress);
      } catch (err) {
        if (req.signal.aborted) await finishAborted(args, progress.reply);
        else await finishFailed(args, err, send, progress, telemetry);
        // Close the stream also after an abort. There it has no consequence (nobody is listening any more, closeQuietly swallows the error
        // of an already closed controller), but a ReadableStream that never ends would otherwise stay open: in the test every read of the
        // answer would hang until the timeout.
        closeQuietly();
        return;
      }

      await finishCompleted(args, send, progress, telemetry);
      closeQuietly();
    },
  });
}
