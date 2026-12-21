import "server-only";

import { failoverEnabled, streamWithFailover, type ServerProvider } from "@/server/llm-failover";
import { retryStream, withRetry, type RetryEvent } from "@/server/llm-retry";
import { anthropicComplete, anthropicCompleteStream } from "@/server/llm/anthropic";
import {
  anthropicModel,
  DEFAULT_MAX_OUTPUT_TOKENS,
  endpointApiKey,
  endpointChatUrl,
  geminiByokModel,
  openaiModel,
  geminiApiKey,
  llmConfig,
  providerLabel,
  serverConfigFor,
  zaiModelFor,
} from "@/server/llm/config";
import { customComplete, customCompleteStream } from "@/server/llm/custom";
import { geminiComplete, geminiCompleteStream } from "@/server/llm/gemini";
import { openaiComplete, openaiCompleteStream } from "@/server/llm/openai";
import type { LlmMessage, LlmOverride, LlmResult } from "@/server/llm/types";
import { zaiCompleteStream } from "@/server/llm/zai";
import { streamDeadlines, turnDeadline } from "@/server/llm/http";

/**
 * The SDK streams (Anthropic, OpenAI, Gemini, whether with own key or on the server key) get the same deadlines as Z.ai and
 * custom: first chunk and idle (streamDeadlines), plus the turn's total deadline (turnDeadline). Otherwise a provider that
 * sends nothing any more would hang until Vercel aborts, and no catch would return the reservations. The deadline for the
 * first chunk is generous; thinking models are silent longer at first.
 *
 * An abort always arrives with the signal's reason (TimeoutError of the deadline, AbortError of the user), not with what the
 * SDK makes of it: Gemini throws an AbortError, Anthropic and OpenAI even end the stream without an error, and half the text
 * would count as a finished answer.
 */
export const SDK_FIRST_CHUNK_TIMEOUT_MS = 90_000;

async function* withDeadlines(
  signal: AbortSignal | undefined,
  run: (signal: AbortSignal) => AsyncGenerator<string>
): AsyncGenerator<string> {
  const guard = streamDeadlines(signal, SDK_FIRST_CHUNK_TIMEOUT_MS);
  try {
    for await (const chunk of run(guard.signal)) {
      guard.received();
      yield chunk;
      guard.awaiting();
    }
    guard.signal.throwIfAborted();
  } catch (err) {
    guard.signal.throwIfAborted();
    throw err;
  } finally {
    guard.stop();
  }
}


/**
 * One completion on a user's own BYOK account (`override`): the server's configured provider never enters the picture, so
 * this works even with no server key at all. Throws on transport errors, non-2xx responses and empty replies. The only
 * caller is /api/settings/api-key's "test this key" call, which surfaces the error message as-is (deliberately the one place
 * raw provider text stays user-visible, see that route's own comment). A turn without an own key always runs as a stream
 * (chatCompleteStream), so there is no server path here; /api/chat uses classifyLlmFailure to turn an error into a message
 * that reveals nothing.
 */
export async function chatComplete(opts: {
  system: string;
  messages: LlmMessage[];
  maxOutputTokens?: number;
  override: LlmOverride;
}): Promise<LlmResult> {
  return withRetry(() => chatCompleteOnce(opts), { label: providerLabel(opts.override) });
}

async function chatCompleteOnce(opts: {
  system: string;
  messages: LlmMessage[];
  maxOutputTokens?: number;
  override: LlmOverride;
}): Promise<LlmResult> {
  const { provider, apiKey } = opts.override;
  const call = {
    system: opts.system,
    messages: opts.messages,
    maxOutputTokens: opts.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
    apiKey,
  };

  if (provider === "anthropic") {
    return anthropicComplete({ ...call, model: anthropicModel() });
  }
  if (provider === "openai") {
    return openaiComplete({ ...call, model: openaiModel() });
  }
  if (provider === "custom") {
    return customComplete({ ...call, endpoint: opts.override.baseUrl, model: opts.override.model });
  }
  return geminiComplete({ ...call, model: geminiByokModel() });
}

/**
 * Same dispatch as chatComplete, but yields text deltas as they arrive instead of waiting for the full reply; /api/chat
 * consumes this to stream the reply to the client turn by turn. Only used by the chat route: the settings BYOK "test this
 * key" call and anything else that just needs the final text keeps using chatComplete.
 *
 * Doesn't itself throw LlmEmptyReplyError: an empty stream (the generator completing having yielded nothing) is
 * indistinguishable from "the model legitimately said nothing" until the caller has seen the whole thing, so detecting that
 * is left to the caller (checking the accumulated text once the generator completes), same as every provider function below
 * already does for its own non-streaming counterpart.
 *
 * `signal`, when given, is threaded into whichever provider call actually runs (all three SDKs plus plain fetch accept an
 * AbortSignal), so a user stopping generation client-side stops the upstream provider call too, not just the delivery to the
 * browser; /api/chat passes its own Request's signal straight through.
 *
 * A turn has a single total deadline (turnDeadline in http.ts): it covers all attempts, the waits in between and the
 * fallback provider, so none of it reaches the route's maxDuration.
 */
export async function* chatCompleteStream(opts: {
  system: string;
  messages: LlmMessage[];
  maxOutputTokens?: number;
  override?: LlmOverride;
  signal?: AbortSignal;
  /**
   * Called when an attempt failed on something transient and another follows right away (see llm-retry.ts). The chat route
   * then tells the browser that it is taking a bit longer.
   */
  onRetry?: (event: RetryEvent) => void;
  /**
   * Called before a server provider is asked, when a failover is possible (llm-failover.ts). The route learns which provider the
   * turn really ran on, for the log. Never for a BYOK call.
   */
  onProvider?: (provider: ServerProvider) => void;
  /**
   * When the request began at the route (Date.now()): the total deadline then only counts what is left up to the upper bound.
   * Without it, now.
   */
  requestStartedAt?: number;
  /**
   * Called at the end of a stream whose answer is incomplete: cut off at the output limit or ended without a finish from the
   * provider (finish.ts). A content filter or a reported error throws.
   */
  onTruncated?: () => void;
}): AsyncGenerator<string> {
  const deadline = turnDeadline(opts.signal, opts.requestStartedAt);
  const attempt = { ...opts, signal: deadline.signal };
  try {
    if (!opts.override && failoverEnabled()) {
      yield* streamWithFailover(
        (serverProvider) =>
          retryStream(() => chatCompleteStreamOnce({ ...attempt, serverProvider }), {
            signal: deadline.signal,
            onRetry: opts.onRetry,
            label: providerLabel(undefined, serverProvider),
          }),
        { signal: deadline.signal, onProvider: opts.onProvider }
      );
      return;
    }
    yield* retryStream(() => chatCompleteStreamOnce(attempt), {
      signal: deadline.signal,
      onRetry: opts.onRetry,
      label: providerLabel(opts.override),
    });
  } finally {
    deadline.stop();
  }
}

async function* chatCompleteStreamOnce(opts: {
  system: string;
  messages: LlmMessage[];
  maxOutputTokens?: number;
  override?: LlmOverride;
  signal?: AbortSignal;
  serverProvider?: ServerProvider;
  onTruncated?: () => void;
}): AsyncGenerator<string> {
  // What every path gets. Model, key and signal are named by each call itself.
  const request = {
    system: opts.system,
    messages: opts.messages,
    maxOutputTokens: opts.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
    onTruncated: opts.onTruncated,
  };

  if (opts.override) {
    const { provider, apiKey } = opts.override;
    const call = { ...request, apiKey };
    if (provider === "anthropic") {
      yield* withDeadlines(opts.signal, (signal) =>
        anthropicCompleteStream({ ...call, model: anthropicModel(), signal })
      );
      return;
    }
    if (provider === "openai") {
      yield* withDeadlines(opts.signal, (signal) => openaiCompleteStream({ ...call, model: openaiModel(), signal }));
      return;
    }
    if (provider === "custom") {
      yield* customCompleteStream({
        ...call,
        endpoint: opts.override.baseUrl,
        model: opts.override.model,
        signal: opts.signal,
        source: "byok",
      });
      return;
    }
    yield* withDeadlines(opts.signal, (signal) =>
      geminiCompleteStream({ ...call, model: geminiByokModel(), signal })
    );
    return;
  }

  const config = opts.serverProvider ? serverConfigFor(opts.serverProvider) : llmConfig();
  if (!config) throw new Error("no LLM provider configured");

  if (config.provider === "zai") {
    yield* zaiCompleteStream({ ...request, model: zaiModelFor(config.model, opts.messages), signal: opts.signal });
    return;
  }
  if (config.provider === "endpoint") {
    yield* customCompleteStream({
      ...request,
      endpoint: endpointChatUrl(),
      model: config.model,
      apiKey: endpointApiKey(),
      signal: opts.signal,
      source: "server",
    });
    return;
  }
  yield* withDeadlines(opts.signal, (signal) =>
    geminiCompleteStream({ ...request, model: config.model, apiKey: geminiApiKey() ?? "", signal })
  );
}
