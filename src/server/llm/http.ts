import "server-only";

import { optionalEnv } from "@/server/env-value";
import { readCappedStream } from "@/server/http/capped-stream";
import { parseRetryAfter } from "@/server/llm-retry";
import { cutOffByReason, openAiFinish } from "@/server/llm/finish";
import { LlmEmptyReplyError, LlmReportedError, type LlmResult } from "@/server/llm/types";
import { captureError } from "@/shared/lib/observability";

// Shared by the fetch paths (Z.ai, custom slot, analysis): errors, time limit, size limit, SSE reader.

/**
 * The error for an unsuccessful HTTP response of a fetch path. Format as before ("<provider> <status>: <detail>",
 * classifyLlmFailure reads the status from it), plus the wait from the Retry-After header, so the retry (llm-retry.ts)
 * follows a provider that says itself how long it needs. `headers` is missing in the test stand-ins, hence the careful reading.
 */
export function providerHttpError(label: string, res: Response, detail: string): Error {
  const error = new Error(`${label} ${res.status}: ${detail || res.statusText}`);
  const retryAfterMs = parseRetryAfter(res.headers?.get?.("retry-after"));
  if (retryAfterMs !== null) Object.assign(error, { retryAfterMs });
  return error;
}

export type OpenAiCompatibleResponse = {
  choices?: {
    message?: { content?: string; reasoning_content?: string };
    finish_reason?: string | null;
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string };
};

/** A `finish_reason` a foreign server sends as something other than text counts as none. */
const textReason = (reason: unknown): string | undefined => (typeof reason === "string" && reason ? reason : undefined);

/** No provider error message goes into an error (and so into the log) longer than this. */
const MAX_REPORTED_ERROR_CHARS = 300;

/** A status like HTTP, as a number or digit string; some providers' error codes ("1305") are none. */
function httpStatus(value: unknown): number | undefined {
  const status = typeof value === "number" || typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(status) && status >= 400 && status < 600 ? status : undefined;
}

/**
 * The error a provider itself reports in a response with status 200 (`error` or `object: "error"`). As with an HTTP error
 * response, only the parsed message goes on, never the raw frame.
 */
function reportedError(label: string, error: unknown): LlmReportedError {
  const info = (typeof error === "string" ? { message: error } : (error ?? {})) as {
    message?: unknown;
    code?: unknown;
    status?: unknown;
  };
  const message =
    typeof info.message === "string" ? info.message.slice(0, MAX_REPORTED_ERROR_CHARS) : "ohne lesbare Meldung";
  return new LlmReportedError(label, message, httpStatus(info.code) ?? httpStatus(info.status));
}

/**
 * Reads an unsuccessful response of a fetch path and throws the matching error. Only a PARSED error message in the expected
 * JSON form is passed on, never the raw body: if `endpoint` got past the SSRF check (or a provider is compromised), an
 * arbitrary body must not become a channel to the user. The only exception is `rawFallbackChars` for Z.ai, whose fixed
 * address is trustworthy: if the form is missing, that many characters of raw text go into the message. `reportUnparsable`
 * logs a response without a readable message (status and length only).
 */
export async function throwProviderError(
  label: string,
  res: Response,
  opts: { rawFallbackChars?: number; reportUnparsable?: boolean } = {}
): Promise<never> {
  const raw = await readCappedText(res, MAX_RESPONSE_BYTES).catch(() => "");
  let detail = opts.rawFallbackChars ? raw.slice(0, opts.rawFallbackChars) : "";
  try {
    const parsed = JSON.parse(raw) as OpenAiCompatibleResponse;
    if (parsed.error?.message) detail = parsed.error.message;
  } catch {
    // Not the expected form: pass nothing on from the body (except the raw-text fallback).
  }
  if (opts.reportUnparsable && !detail) {
    captureError("llm.custom_provider_unparsable_error", new Error(`HTTP ${res.status}`), {
      status: res.status,
      bodyChars: raw.length,
    });
  }
  throw providerHttpError(label, res, detail);
}

/**
 * What happens with `reasoning_content` (a model's thinking text): `fallback` takes it if `content` is empty (a foreign
 * endpoint that puts its answer there), `drop` never. Z.ai reads with `drop`: models that always think (zaiThinkingParams)
 * send their intermediate steps there, and those do not belong in the chat.
 */
export type ReasoningUse = "fallback" | "drop";

/**
 * Text and usage from a successful, non-streamed answer. `content` is the actual answer; `reasoning_content` only steps in
 * if nothing else is there. Usage exists only if the provider delivers both numbers. A reported error, or a finish reason
 * with which the provider stopped the answer, throws (finish.ts); a truncated answer stays as it is.
 */
export function readCompletion(
  json: OpenAiCompatibleResponse,
  label: string,
  opts: { reasoning?: ReasoningUse } = {}
): LlmResult {
  if (json.error) throw reportedError(label, json.error);
  const reason = textReason(json.choices?.[0]?.finish_reason);
  if (reason) cutOffByReason(openAiFinish(reason), label, reason);
  const message = json.choices?.[0]?.message;
  const reasoning = opts.reasoning === "drop" ? "" : message?.reasoning_content?.trim();
  const text = (message?.content?.trim() || reasoning) ?? "";
  if (!text) throw new LlmEmptyReplyError(label);

  const usage =
    json.usage &&
    typeof json.usage.prompt_tokens === "number" &&
    typeof json.usage.completion_tokens === "number"
      ? { inputTokens: json.usage.prompt_tokens, outputTokens: json.usage.completion_tokens }
      : null;

  return { text, usage };
}

type OpenAiStreamChunk = {
  choices?: { delta?: { content?: string; reasoning_content?: string }; finish_reason?: string | null }[];
  error?: unknown;
  object?: unknown;
};

export type SseOptions = {
  reasoning?: ReasoningUse;
  /** Der Anbieter in Fehlermeldungen. */
  label?: string;
  /** Even after `[DONE]` an answer without a finish reason counts as incomplete (Z.ai always names one). */
  requireFinishReason?: boolean;
  /** The stream ended but the answer is incomplete: cut off at a limit or without a finish. */
  onTruncated?: () => void;
};

/**
 * Shared by zaiCompleteStream and customCompleteStream, both speak the same OpenAI-compatible chat/completions SSE dialect:
 * newline-delimited `data: {...}` frames separated by a blank line, terminated by `data: [DONE]`. Buffers across chunk
 * boundaries since a network read can split a frame anywhere. Line endings are normalised to LF, as the specification also
 * allows CRLF and CR; a CR at the end of the buffer waits, because its LF can arrive in the next chunk. If the reader ends
 * early ([DONE], limit, abort at the consumer), the `finally` cancels the response, otherwise generation at the provider
 * keeps running unread. `maxBytes` bounds total bytes read (see MAX_RESPONSE_BYTES below, defined after this function but
 * only ever read once this one is actually called, well after module init), harmless for zaiCompleteStream (Z.ai's own
 * max_tokens already keeps it far under this in practice), a real bound for customCompleteStream's user-supplied endpoint.
 *
 * A reported error (`error`, `object: "error"`, an `event: error` frame) and a finish reason with which the provider stopped
 * the answer (finish.ts) throw. An answer is done with a finish reason or, without one, with `[DONE]`: some own servers name
 * none. If the connection closes with neither, it is incomplete.
 */
export async function* readOpenAiCompatibleSse(
  body: ReadableStream<Uint8Array>,
  maxBytes: number = MAX_RESPONSE_BYTES,
  opts: SseOptions = {}
): AsyncGenerator<string> {
  const label = opts.label ?? "Anbieter";
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let total = 0;
  /** The finish reason as soon as one came: cut off (true) or done (false). */
  let cutOff: boolean | undefined;
  const settle = (sawDone: boolean) => {
    if (cutOff ?? (!sawDone || opts.requireFinishReason)) opts.onTruncated?.();
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        // At the end what is still in the buffer counts too: a held-back CR is now a line end, and a last frame without a blank line
        // after it (stream without [DONE]) is still evaluated.
        buffer = (buffer + decoder.decode()).replace(/\r\n|\r/g, "\n");
        if (!buffer.trim()) break;
        buffer += "\n\n";
      } else {
        total += value.byteLength;
        if (total > maxBytes) {
          throw new Error(`Antwort überschreitet das Limit von ${maxBytes} Bytes.`);
        }
        buffer += decoder.decode(value, { stream: true });
        buffer = buffer.replace(/\r\n|\r(?!$)/g, "\n");
      }
      let sep: number;
      while ((sep = buffer.indexOf("\n\n")) !== -1) {
        const frame = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const errorEvent = /^event:[ \t]*error[ \t]*$/m.test(frame);
        for (const line of frame.split("\n")) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const data = trimmed.slice(5).trim();
          if (data === "[DONE]") {
            settle(true);
            return;
          }
          let parsed: unknown;
          try {
            parsed = JSON.parse(data);
          } catch {
            if (errorEvent) throw reportedError(label, undefined);
            continue;
          }
          const chunk = (parsed ?? {}) as OpenAiStreamChunk;
          if (errorEvent || chunk.error || chunk.object === "error") throw reportedError(label, chunk.error ?? chunk);
          const choice = chunk.choices?.[0];
          // Same last-resort fallback as the non-streaming reply: content is
          // the real answer, reasoning_content only stands in when a chunk
          // carries nothing else (thinking is off for Z.ai, so this should
          // rarely fire there; a BYOK custom endpoint controls its own
          // thinking flag, so it's kept here too for parity).
          const text =
            choice?.delta?.content || (opts.reasoning === "drop" ? "" : choice?.delta?.reasoning_content) || "";
          if (text) yield text;
          const reason = textReason(choice?.finish_reason);
          if (reason) cutOff = cutOffByReason(openAiFinish(reason), label, reason);
        }
      }
      if (done) break;
    }
    settle(false);
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// ─── Own endpoints: every OpenAI-compatible chat/completions endpoint ──────
// The custom slot (BYOK: address and model with the key, settings → "Own API keys") and the operator's LLM_BASE_URL
// (llm/custom.ts): Z.ai, DeepSeek, Groq, OpenRouter, an own gateway, all in OpenAI's form. The fields with which Z.ai
// controls thinking (zaiThinkingParams) only go to an address on Z.ai's host (isZaiEndpoint in llm/config.ts): another
// server does not know them and may reject the request. The chat through an own endpoint does not send them at all, only
// OpenAI's fields; the analysis (llm/analyze.ts) sends them if the address points to api.z.ai.
//
// Unlike Z.ai's own fixed endpoint, `endpoint` here is a user-supplied URL that already passed the SSRF check
// (url-safety.ts) but has none of Z.ai's uptime/latency/size guarantees: any signed-in Free user can point it at anything
// reachable, so the requests get two bounds Z.ai doesn't need:
//
// A time limit (streamDeadlines for streams, withProviderTimeout for the non-streamed calls): a hanging endpoint would
// otherwise tie up the request as long as the platform allows (/api/chat: maxDuration 300 s).
//
// MAX_RESPONSE_BYTES: an unbounded read would otherwise let a misbehaving or malicious endpoint force an arbitrarily large
// response straight into memory just because the connection itself succeeded. Enforced in readCappedText (this file's
// non-streaming reads) and readOpenAiCompatibleSse above (shared with zaiCompleteStream too, harmless there: Z.ai's own
// max_tokens already keeps it far under this ceiling in practice).
const CUSTOM_PROVIDER_TIMEOUT_MS = 60_000;
export const MAX_RESPONSE_BYTES = 2_000_000; // ~2 MB, generous over a real reply's realistic size

/** How long the custom slot may take up to the first chunk of text (Z.ai: ZAI_FIRST_CHUNK_TIMEOUT_MS). */
export const CUSTOM_FIRST_CHUNK_TIMEOUT_MS = 60_000;

/**
 * How long a stream may be silent after the first chunk of text before it counts as hanging. Every chunk of text restarts
 * the deadline: a slow but steadily writing answer is no outage. Overridable via LLM_STREAM_IDLE_TIMEOUT_MS.
 */
export const STREAM_IDLE_TIMEOUT_MS = 45_000;

/**
 * Total limit of a turn, across all attempts, waits and the fallback provider (turnDeadline). It lies clearly below the
 * route's maxDuration (300 s), so the route can afterwards still send `error`, return the reservations and withdraw the
 * question, instead of being cut off hard by the host. Overridable via LLM_STREAM_TOTAL_TIMEOUT_MS, but never above
 * STREAM_TOTAL_TIMEOUT_CEILING_MS. Counted from the start of the request, a turn ends after the ceiling at the latest.
 */
export const STREAM_TOTAL_TIMEOUT_MS = 270_000;
export const STREAM_TOTAL_TIMEOUT_CEILING_MS = 285_000;

/** A positive number from the environment in milliseconds, otherwise the default. */
function msFromEnv(name: string, fallback: number): number {
  const value = Number(optionalEnv(name));
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

const timedOut = (what: string, ms: number) => new DOMException(`${what} within ${ms} ms`, "TimeoutError");
const joined = (signal: AbortSignal | undefined, own: AbortSignal) => (signal ? AbortSignal.any([signal, own]) : own);

/**
 * A turn's total deadline: created once (llm/chat.ts) and passed to every attempt, so retries do not get the limit anew each
 * time. When it runs out, `signal` aborts with a TimeoutError, also in the middle of a wait before the next attempt, and no
 * further one follows. `requestStartedAt` is the start of the request at the route: what passed before reduces the room up
 * to the ceiling. `stop()` cleans up in the `finally`.
 */
export function turnDeadline(signal: AbortSignal | undefined, requestStartedAt: number = Date.now()) {
  const totalMs = Math.min(
    msFromEnv("LLM_STREAM_TOTAL_TIMEOUT_MS", STREAM_TOTAL_TIMEOUT_MS),
    STREAM_TOTAL_TIMEOUT_CEILING_MS
  );
  const ms = Math.max(0, Math.min(totalMs, requestStartedAt + STREAM_TOTAL_TIMEOUT_CEILING_MS - Date.now()));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(timedOut("stream not finished", ms)), ms);
  return { signal: joined(signal, controller.signal), stop: () => clearTimeout(timer) };
}

/**
 * The time limits of an attempt, a building block for all paths: a deadline up to the first chunk of text (`firstChunkMs`),
 * then an idle deadline that restarts with every chunk. The total limit comes with `signal` (turnDeadline). When one runs
 * out, `signal` aborts with a TimeoutError, also in the middle of reading the body. A TimeoutError is no "try again right
 * away" for llm-retry.ts (each attempt would otherwise cost the whole deadline again), but exactly the case for
 * llm-failover.ts where another provider is the right answer. The user's abort stays an AbortError and triggers none of this.
 *
 * The deadline up to the first chunk of text runs from the call. `received()` pauses the provider deadline while the consumer
 * processes a chunk (otherwise its slowness would count against the provider), `awaiting()` then starts the idle deadline,
 * `stop()` cleans everything up in the `finally`.
 */
export function streamDeadlines(signal: AbortSignal | undefined, firstChunkMs: number) {
  const controller = new AbortController();
  const idleMs = msFromEnv("LLM_STREAM_IDLE_TIMEOUT_MS", STREAM_IDLE_TIMEOUT_MS);

  let phase: ReturnType<typeof setTimeout> | undefined;
  const arm = (what: string, ms: number) => {
    clearTimeout(phase);
    phase = setTimeout(() => controller.abort(timedOut(what, ms)), ms);
  };
  arm("no first chunk", firstChunkMs);

  return {
    signal: joined(signal, controller.signal),
    received: () => clearTimeout(phase),
    awaiting: () => arm("no chunk", idleMs),
    stop: () => clearTimeout(phase),
  };
}

/**
 * Merges the caller's own AbortSignal with the fixed total timeout above, for the non-streamed calls (stream calls take
 * streamDeadlines).
 */
export function withProviderTimeout(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(CUSTOM_PROVIDER_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

/** The text of a response, at most `maxBytes`; above that it throws and cancels the rest (readCappedStream). */
export async function readCappedText(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return res.text();
  return readCappedStream(res.body, maxBytes, () => new Error(`Antwort überschreitet das Limit von ${maxBytes} Bytes.`));
}
