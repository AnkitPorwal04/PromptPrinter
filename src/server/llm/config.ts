import "server-only";

import { optionalEnv } from "@/server/env-value";
import type { ServerProvider } from "@/server/llm-failover";
import type { LlmConfig, LlmMessage, LlmOverride } from "@/server/llm/types";
import { isSelfHosted } from "@/server/self-hosted";

// Selection of the server provider, default models and the settings that apply to every provider path (token limit, SDK
// retries switched off).

// GLM-4.5-Air, cost-tier default (verified against the live Z.ai account,
// 2026-07): $0.20/$1.10 per M input/output tokens vs. glm-5-turbo's
// $1.20/$4.00, 6x/3.6x cheaper, and a quick quality check against a real
// product prompt came back coherent and well-structured. Every chat turn goes
// through this (the only thing this app generates since the standalone
// generate pipeline was removed, 2026-07-17), so the model choice is the
// single biggest cost lever in the app. Overridable via ZAI_MODEL without a
// code change if quality needs dialing back up for a given deployment.
const ZAI_DEFAULT_MODEL = "glm-4.5-air";
export const ZAI_ENDPOINT = "https://api.z.ai/api/paas/v4/chat/completions";

export const GEMINI_DEFAULT_MODEL = "gemini-3.5-flash";

// BYOK defaults, a user's own account, so cost isn't a lever here the way it is for ZAI_DEFAULT_MODEL; these just need to be
// a solid, current model per provider, worth revisiting as each provider's lineup moves on. Overridable without a new
// release if a provider switches a model off (anthropicModel, openaiModel, geminiByokModel).
export const ANTHROPIC_DEFAULT_MODEL = "claude-sonnet-5";
export const OPENAI_DEFAULT_MODEL = "gpt-5.1";

/** The Anthropic model of a BYOK turn: `ANTHROPIC_MODEL`, otherwise the default (also for an empty value). */
export function anthropicModel(): string {
  return optionalEnv("ANTHROPIC_MODEL") ?? ANTHROPIC_DEFAULT_MODEL;
}

/** The OpenAI model of a BYOK turn: `OPENAI_MODEL`, otherwise the default (also for an empty value). */
export function openaiModel(): string {
  return optionalEnv("OPENAI_MODEL") ?? OPENAI_DEFAULT_MODEL;
}

/**
 * The Gemini model of a BYOK turn. The same variable as for the server provider (`GEMINI_MODEL`): if a Gemini model is
 * switched off, it is off for both paths.
 */
export function geminiByokModel(): string {
  return optionalEnv("GEMINI_MODEL") ?? GEMINI_DEFAULT_MODEL;
}

// Thinking is disabled on the Z.ai path (below), so this is a hard ceiling on
// the visible reply, not a budget shared with invisible reasoning tokens.
// 6144 tokens is roughly 20-25k characters, comfortably above what a finished,
// paste-ready prompt from a chat turn needs while capping the cost/latency
// tail if a model ever rambles; the previous 8192 was found oversized against
// real replies observed in practice. MAX_ASSISTANT_MESSAGE_CHARS
// (chat-limits.ts) is sized to sit above this ceiling — raise one and check
// the other, see that file's own comment.
export const DEFAULT_MAX_OUTPUT_TOKENS = 6144;

/**
 * The provider SDKs retry on their own (Anthropic and OpenAI 2 times, Gemini up to 5). That is switched off here: retrying
 * happens centrally in llm-retry.ts, with one rule for all four providers and feedback to the browser. Two retrying layers
 * would give up to 3 x 3 attempts.
 */
export const SDK_NO_RETRY = { maxRetries: 0 } as const;
export const GEMINI_NO_RETRY = { httpOptions: { retryOptions: { attempts: 1 } } } as const;

/**
 * Gemini runs on API version `v1beta`, fixed in code. Without one the SDK takes `v1` (or what `GOOGLE_GENAI_API_VERSION`
 * says), and `v1` lacks the `-latest` aliases and some `-preview` models that an own key can name in `GEMINI_MODEL`. The
 * value in code takes precedence over the environment variable. The same version is named by the export in
 * shared/lib/prompt-export.ts.
 */
export const GEMINI_API_VERSION = "v1beta";

/** The provider of this call for a retry's log line (no secret). */
export function providerLabel(override: LlmOverride | undefined, serverProvider?: ServerProvider): string {
  return override?.provider ?? serverProvider ?? llmConfig()?.provider ?? "stub";
}

/**
 * The server provider a call should run on EXACTLY (failover, llm-failover.ts), instead of the one llmConfig() chooses on
 * its own. Without that provider's key it is null: a failover to an unconfigured provider does not silently fall back to the other.
 */
export function serverConfigFor(provider: ServerProvider): LlmConfig | null {
  if (provider === "zai" && zaiApiKey()) {
    return { provider: "zai", model: optionalEnv("ZAI_MODEL") ?? ZAI_DEFAULT_MODEL };
  }
  if (provider === "gemini" && geminiApiKey()) {
    return { provider: "gemini", model: optionalEnv("GEMINI_MODEL") ?? GEMINI_DEFAULT_MODEL };
  }
  return null;
}

/**
 * Which provider is configured, if any, also the display name for storage. Order: Z.ai, Gemini, then the own endpoint
 * (`endpoint`). It comes last so a set Z.ai key is never silently displaced by a second variable; server/env.ts warns if
 * LLM_BASE_URL stays unused because of that.
 */
export function llmConfig(): LlmConfig | null {
  if (zaiApiKey()) {
    return { provider: "zai", model: optionalEnv("ZAI_MODEL") ?? ZAI_DEFAULT_MODEL };
  }
  if (geminiApiKey()) {
    return { provider: "gemini", model: optionalEnv("GEMINI_MODEL") ?? GEMINI_DEFAULT_MODEL };
  }
  const endpointModel = optionalEnv("LLM_MODEL");
  if (optionalEnv("LLM_BASE_URL") && endpointModel) {
    return { provider: "endpoint", model: endpointModel };
  }
  return null;
}

/**
 * The chat address of the own endpoint: `LLM_BASE_URL` is the base, as with OpenAI SDKs and Ollama
 * (`http://localhost:11434/v1`), and `/chat/completions` is added. If it is already there, the address stays as it is. The
 * check of the address (single-instance or public and https) is done by llm/custom.ts before every call.
 */
export function endpointChatUrl(): string {
  const base = (optionalEnv("LLM_BASE_URL") ?? "").replace(/\/+$/, "");
  return /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`;
}

/** The own endpoint's key, if it requires one. Ollama and LM Studio need none. */
export function endpointApiKey(): string {
  return optionalEnv("LLM_API_KEY") ?? "";
}

/**
 * Does a turn without an own key run on the operator's endpoint in single-instance operation? Then it costs the operator
 * nothing per call and does not count against plan and free allowance (server/model-call.ts, server/session.ts). On
 * promptprinter.app this is never true: SELF_HOSTED is missing there, and on Vercel it does not apply (server/self-hosted.ts).
 */
export function selfHostedEndpointActive(): boolean {
  return isSelfHosted() && llmConfig()?.provider === "endpoint";
}

// The server keys, as they go to the provider. Empty and whitespace-only count as not set (env.ts and llm-failover.ts see it
// the same way), and a line break behind the pasted key does not make the header invalid.
export function zaiApiKey(): string | undefined {
  return optionalEnv("ZAI_API_KEY");
}

export function geminiApiKey(): string | undefined {
  return optionalEnv("GEMINI_API_KEY");
}

/**
 * Z.ai's vision model.
 *
 * Checked against the real account: glm-4.6v and glm-4.5v both accept the OpenAI-compatible image_url form with a data URI;
 * glm-4v-flash does not exist there. Overridable without a code change, same line as ZAI_MODEL.
 */
export const ZAI_VISION_DEFAULT_MODEL = "glm-4.6v";

/**
 * Which Z.ai model answers this history?
 *
 * The default cost model glm-4.5-air sees no images. If the history carries one, EXACTLY THIS turn goes to the vision model:
 * more expensive, but only when someone sent an image. If a later turn without an image shows none any more (the
 * attachments drop out of the model budget, see attachment-model.ts), it runs on the cheap model again.
 */
export function zaiModelFor(textModel: string, messages: readonly LlmMessage[]): string {
  return messages.some((m) => m.images?.length) ? zaiVisionModel() : textModel;
}

/**
 * How a Z.ai call controls thinking. The GLM models up to glm-5.2 switch it off with `thinking: disabled`; glm-5.3 and newer
 * always think and reject that with 400 (code 1210, checked on a real account), where it is `reasoning_effort: "low"`. The
 * thinking text itself never reaches the user (http.ts, `reasoning: "drop"`).
 */
export function zaiThinkingParams(model: string): Record<string, unknown> {
  return /^glm-(5\.([3-9]|\d{2,})|[6-9])/.test(model)
    ? { reasoning_effort: "low" }
    : { thinking: { type: "disabled" } };
}

/**
 * Does a request to this address go to Z.ai? What matters is the host of ZAI_ENDPOINT, not who set the address: the custom
 * slot or LLM_BASE_URL on api.z.ai is Z.ai too. Only there do the fields from zaiThinkingParams belong; another
 * OpenAI-compatible server does not know them and may therefore reject the request.
 */
export function isZaiEndpoint(endpoint: string): boolean {
  try {
    return new URL(endpoint).hostname === new URL(ZAI_ENDPOINT).hostname;
  } catch {
    return false;
  }
}

/** The Z.ai vision model: `ZAI_VISION_MODEL`, otherwise the default (also for an empty value). */
export function zaiVisionModel(): string {
  return optionalEnv("ZAI_VISION_MODEL") ?? ZAI_VISION_DEFAULT_MODEL;
}
