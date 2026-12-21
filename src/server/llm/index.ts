import "server-only";

// The one place that talks to a model provider. /api/chat (chatCompleteStream, the streamed reply itself) and
// /api/settings/api-key (chatComplete, the one-off "test this key" call before it's ever stored) both go through this
// module and never touch provider SDKs or fetch shapes themselves, so switching or adding a provider is a change here only.
//
// Server-side provider priority (first configured key wins), used whenever the caller has no BYOK override:
//   1. Z.ai: ZAI_API_KEY (primary; OpenAI-compatible chat/completions)
//   2. Gemini: GEMINI_API_KEY (kept as secondary: the code existed and works)
//   3. the operator's own endpoint: LLM_BASE_URL + LLM_MODEL (OpenAI-compatible, e.g. Ollama; via the custom slot's path,
//      custom.ts)
//   4. none: the routes fall back to their stub responses, so the whole flow stays testable without any key (deliberate,
//      see CLAUDE.md).
// With BOTH server keys set, Gemini is also the fallback when Z.ai is DOWN, not just the choice when Z.ai is missing:
// llm-failover.ts decides when (after the retries, only for an outage, never for a BYOK call) and keeps the circuit breaker.
// This file only passes the provider through (`serverProvider`).
//
// BYOK (settings → "Own API keys"): a signed-in user can store their own Anthropic/OpenAI/Gemini key (encrypted,
// src/server/security/crypto.ts) and have their calls run against their own account instead of Z.ai, or plug in a generic
// "custom" endpoint (their own label + chat-completions URL + model: Z.ai, DeepSeek, Groq, OpenRouter, a self-hosted
// gateway, anything OpenAI-compatible). Z.ai's own server-default key is never a BYOK choice itself, it's the platform's own
// default, not something a user brings a spare key for, but a user's own Z.ai key fits perfectly through 'custom'. See
// ByokProvider/LlmOverride below.
//
// ─── Layout ─────────────────────────────────────────────────────────────────
// This file is only the public surface: "@/server/llm" stays the only import routes and tests know. The code lives in one
// file per provider.
//
//   types.ts      types, LlmEmptyReplyError, classifyLlmFailure
//   config.ts     selection of the server provider (llmConfig, serverConfigFor), default models, token limit, SDK retries
//                 switched off
//   chat.ts       chatCompleteStream (server provider and BYOK, with retry and failover) and chatComplete (BYOK only, for
//                 the key test)
//   analyze.ts    analyzeComplete: the single analysis of the project memory
//   zai.ts        Z.ai (fetch, stream with a time limit up to the first chunk of text)
//   custom.ts     custom slot (fetch, SSRF check, size and time limit)
//   gemini.ts     Gemini (SDK)
//   anthropic.ts  Anthropic (SDK, BYOK)
//   openai.ts     OpenAI (SDK, BYOK)
//   messages.ts   history and images in each provider's form
//   http.ts       what the fetch paths share: errors, time limit, size limit, SSE reader
//   finish.ts     each provider's finish reason: done, truncated, filtered or failed
//
// llm-retry.ts and llm-failover.ts live next to it (src/server/): every call goes through them.

export { analyzeComplete } from "@/server/llm/analyze";
export { chatComplete, chatCompleteStream } from "@/server/llm/chat";
export { llmConfig, selfHostedEndpointActive, zaiModelFor } from "@/server/llm/config";
export { toAnthropicMessages, toGeminiContents, toOpenAiSdkMessages } from "@/server/llm/messages";
export { LlmEmptyReplyError, classifyLlmFailure } from "@/server/llm/types";
export type {
  AnalysisImage,
  AnalysisResult,
  ByokProvider,
  LlmConfig,
  LlmFailure,
  LlmMessage,
  LlmOverride,
  LlmResult,
} from "@/server/llm/types";
export { ZAI_FIRST_CHUNK_TIMEOUT_MS } from "@/server/llm/zai";
