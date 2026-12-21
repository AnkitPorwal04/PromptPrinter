import "server-only";

import { LlmBlockedError, LlmReportedError } from "@/server/llm/types";

// Why an answer ends. Every provider names it differently, but it always comes down to one of: it is done, it is incomplete
// (the user sees that on it), or the provider stopped it (content filter, error), in which case it goes like an error.

export type Finish = "complete" | "truncated" | "blocked" | "failed";

// `finish_reason` in OpenAI's form (OpenAI, Z.ai, own endpoints). Z.ai documents `sensitive`,
// `model_context_window_exceeded` and `network_error`, OpenRouter reports `error`, DeepSeek `insufficient_system_resource`,
// Mistral `model_length`.
const OPENAI_REASONS = new Map<string, Finish>([
  ["length", "truncated"],
  ["max_tokens", "truncated"],
  ["model_length", "truncated"],
  ["model_context_window_exceeded", "truncated"],
  ["content_filter", "blocked"],
  ["sensitive", "blocked"],
  ["error", "failed"],
  ["network_error", "failed"],
  ["insufficient_system_resource", "failed"],
]);

/** Outages at the provider: transient, so like a 503 (new attempt before the first word, failover). */
const OUTAGES = new Set(["network_error", "insufficient_system_resource"]);

const ANTHROPIC_REASONS = new Map<string, Finish>([
  ["max_tokens", "truncated"],
  ["model_context_window_exceeded", "truncated"],
  ["refusal", "blocked"],
]);

const GEMINI_FILTERS = new Set([
  "SAFETY",
  "RECITATION",
  "LANGUAGE",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "IMAGE_SAFETY",
  "IMAGE_PROHIBITED_CONTENT",
  "IMAGE_RECITATION",
  "MODEL_ARMOR",
]);

/** An unknown value counts as done: an own server may name the normal end as it likes (`eos`). */
export function openAiFinish(reason: string): Finish {
  return OPENAI_REASONS.get(reason.toLowerCase()) ?? "complete";
}

/** Anthropic's `stop_reason` (`end_turn`, `stop_sequence`, ... count as done). */
export function anthropicFinish(reason: string): Finish {
  return ANTHROPIC_REASONS.get(reason) ?? "complete";
}

/** Gemini's `finishReason`: only `STOP` is a finished end; everything except the filters means truncated. */
export function geminiFinish(reason: string): Finish {
  if (reason === "STOP") return "complete";
  return GEMINI_FILTERS.has(reason) ? "blocked" : "truncated";
}

/** Throws if the provider stopped the answer; otherwise the return value says whether it is truncated. */
export function cutOffByReason(finish: Finish, provider: string, reason: string): boolean {
  if (finish === "blocked") throw new LlmBlockedError(provider, reason);
  if (finish === "failed") {
    throw new LlmReportedError(provider, `finish_reason ${reason}`, OUTAGES.has(reason.toLowerCase()) ? 503 : undefined);
  }
  return finish === "truncated";
}
