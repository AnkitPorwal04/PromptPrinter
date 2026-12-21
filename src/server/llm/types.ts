import "server-only";

import { extractStatusCode } from "@/server/llm-retry";

// Types and error classes that every provider path and every caller share.

/** `endpoint`: the operator's own OpenAI-compatible endpoint (LLM_BASE_URL, llm/config.ts). */
export type LlmConfig = { provider: "zai" | "gemini" | "endpoint"; model: string };

/** Providers a user can bring their own key for (settings → BYOK). */
export type ByokProvider = "anthropic" | "openai" | "gemini" | "custom";

/**
 * A user's own key, passed per-call to bypass the server's configured
 * provider. 'custom' carries its own endpoint + model since there's no
 * built-in default for an arbitrary OpenAI-compatible provider.
 */
export type LlmOverride =
  | { provider: "anthropic" | "openai" | "gemini"; apiKey: string }
  | { provider: "custom"; apiKey: string; baseUrl: string; model: string };

export type LlmMessage = {
  role: "user" | "assistant";
  content: string;
  /**
   * Images belonging to this message (chat attachments). Only user messages carry any. Every provider path below translates
   * them into its own form; a Z.ai turn with images runs on the vision model (zaiModelFor), all other providers are
   * multimodal anyway.
   */
  images?: AnalysisImage[];
};

export type LlmResult = {
  text: string;
  /** Token counts when the provider reports them; null otherwise. */
  usage: { inputTokens: number; outputTokens: number } | null;
};

/**
 * The provider answered, but with nothing usable (blocked, consumed by
 * thinking, …). Distinct from transport/API errors so callers can degrade
 * differently: classifyLlmFailure below buckets it as "empty" so /api/chat
 * can show a specific, actionable message instead of a generic failure note.
 */
export class LlmEmptyReplyError extends Error {
  constructor(provider: string) {
    super(`${provider} returned an empty reply`);
    this.name = "LlmEmptyReplyError";
  }
}

/**
 * The provider's content filter rejected the request or stopped the answer (finish.ts). Goes like any error: nothing is
 * stored or billed. Never retried and no case for the fallback provider.
 */
export class LlmBlockedError extends Error {
  constructor(provider: string, reason: string) {
    super(`${provider} blocked the reply (${reason})`);
    this.name = "LlmBlockedError";
  }
}

/**
 * The provider itself reports an error in a response with status 200: an `error` in the stream or a finish reason naming an
 * abort. A `status` (if the provider names one) decides retry, failover and the message to the user, as with an HTTP response.
 */
export class LlmReportedError extends Error {
  readonly status?: number;
  constructor(provider: string, detail: string, status?: number) {
    super(`${provider} reported an error: ${detail}`);
    this.name = "LlmReportedError";
    this.status = status;
  }
}

/**
 * A small, user-facing bucket for whatever chatComplete/chatCompleteStream
 * threw. QA finding U-4: /api/chat used to embed `err.message` straight into
 * the client-visible detail — raw English provider text carrying the model
 * name and an HTTP status ("Z.ai 429: Rate limit exceeded for model
 * glm-4.5-air"), a broken-language moment plus a small information leak about
 * what's running underneath. The route maps this to a German, non-leaking
 * message; the original error still goes to captureError for the logs.
 */
export type LlmFailure = "rate_limited" | "auth" | "unavailable" | "empty" | "unknown";

export function classifyLlmFailure(err: unknown): LlmFailure {
  // Filtered means the same as empty to the user: no answer; worded differently it may work.
  if (err instanceof LlmEmptyReplyError || err instanceof LlmBlockedError) return "empty";
  const status = extractStatusCode(err);
  if (status === 429) return "rate_limited";
  if (status === 401 || status === 403) return "auth";
  if (status !== null && status >= 500) return "unavailable";
  if (err instanceof DOMException && err.name === "TimeoutError") return "unavailable";
  if (err instanceof Error && /timeout|timed out/i.test(err.message)) return "unavailable";
  return "unknown";
}

export type AnalysisImage = { mediaType: string; base64: string };

export type AnalysisResult = LlmResult & {
  /** Which model actually answered is stored with the brain. */
  model: string;
};

// The calls of the provider functions. Always ONE object, never a list of positional parameters: model, system prompt, text
// and key are all strings. Swapped, the call would still compile and the key would go to the provider as the prompt.

type ProviderCall = {
  model: string;
  system: string;
  maxOutputTokens: number;
  apiKey: string;
};

/** A chat answer in one piece. */
export type ProviderChatCall = ProviderCall & { messages: LlmMessage[] };

/** A streamed chat answer. `signal` and `onTruncated` as in chatCompleteStream (chat.ts). */
export type ProviderStreamCall = ProviderChatCall & { signal?: AbortSignal; onTruncated?: () => void };

/** The single analysis: one block of text, plus images (an empty list without images). */
export type ProviderAnalyzeCall = ProviderCall & { text: string; images: AnalysisImage[]; signal?: AbortSignal };
