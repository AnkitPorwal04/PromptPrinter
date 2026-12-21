import "server-only";

import { assertPublicHttpsUrl, assertServerEndpointUrl } from "@/server/security/url-safety";
import { isSelfHosted } from "@/server/self-hosted";
import { callWithFailover, failoverEnabled, type ServerProvider } from "@/server/llm-failover";
import { withRetry } from "@/server/llm-retry";
import { anthropicAnalyze } from "@/server/llm/anthropic";
import {
  anthropicModel,
  endpointApiKey,
  endpointChatUrl,
  geminiByokModel,
  openaiModel,
  ZAI_ENDPOINT,
  geminiApiKey,
  isZaiEndpoint,
  llmConfig,
  providerLabel,
  serverConfigFor,
  zaiApiKey,
  zaiThinkingParams,
  zaiVisionModel,
} from "@/server/llm/config";
import { geminiAnalyze } from "@/server/llm/gemini";
import {
  MAX_RESPONSE_BYTES,
  readCappedText,
  readCompletion,
  throwProviderError,
  withProviderTimeout,
  type OpenAiCompatibleResponse,
} from "@/server/llm/http";
import { openAiParts } from "@/server/llm/messages";
import { openaiAnalyze } from "@/server/llm/openai";
import {
  type AnalysisImage,
  type AnalysisResult,
  type LlmOverride,
  type ProviderAnalyzeCall,
} from "@/server/llm/types";


// ─── Multimodal single analysis (project brain) ────────────────────────────
//
// A single, non-streamed call with one long text block and optionally a few images. No chat history, no roles, exactly one
// question: hence a function of its own and not a third variant of chatComplete, whose `messages: LlmMessage[]` are plain
// text, and extending them with image parts would have bent every existing caller.
//
// The only provider that needs a different model here is Z.ai: the default cost model glm-4.5-air is text-only. The three
// BYOK providers use their normal model; all are multimodal anyway.


export async function analyzeComplete(opts: {
  system: string;
  text: string;
  images?: AnalysisImage[];
  maxOutputTokens?: number;
  override?: LlmOverride;
  signal?: AbortSignal;
}): Promise<AnalysisResult> {
  if (!opts.override && failoverEnabled()) {
    return callWithFailover(
      (serverProvider) =>
        withRetry(() => analyzeCompleteOnce({ ...opts, serverProvider }), {
          signal: opts.signal,
          label: providerLabel(undefined, serverProvider),
        }),
      { signal: opts.signal }
    );
  }
  return withRetry(() => analyzeCompleteOnce(opts), {
    signal: opts.signal,
    label: providerLabel(opts.override),
  });
}

async function analyzeCompleteOnce(opts: {
  system: string;
  text: string;
  images?: AnalysisImage[];
  maxOutputTokens?: number;
  override?: LlmOverride;
  signal?: AbortSignal;
  serverProvider?: ServerProvider;
}): Promise<AnalysisResult> {
  const images = opts.images ?? [];
  // What every path gets. Model and key are named by each call itself.
  const request = {
    system: opts.system,
    text: opts.text,
    images,
    maxOutputTokens: opts.maxOutputTokens ?? 1500,
    signal: opts.signal,
  };

  if (opts.override) {
    const { provider, apiKey } = opts.override;
    const call = { ...request, apiKey };
    if (provider === "anthropic") {
      return anthropicAnalyze({ ...call, model: anthropicModel() });
    }
    if (provider === "openai") {
      return openaiAnalyze({ ...call, model: openaiModel() });
    }
    if (provider === "custom") {
      return openAiCompatibleAnalyze({
        ...call,
        endpoint: opts.override.baseUrl,
        model: opts.override.model,
        label: "Custom-Provider",
        // The endpoint comes from user input, so check it against SSRF before EVERY request: the same rule as in customComplete.
        endpointCheck: "byok",
      });
    }
    return geminiAnalyze({ ...call, model: geminiByokModel() });
  }

  const config = opts.serverProvider ? serverConfigFor(opts.serverProvider) : llmConfig();
  if (!config) throw new Error("no LLM provider configured");

  if (config.provider === "zai") {
    // Only when images are really included switch to the (more expensive) vision model. An analysis from text-only sources, the
    // normal case, keeps running on the default cost model.
    const model = images.length > 0 ? zaiVisionModel() : config.model;
    return openAiCompatibleAnalyze({
      ...request,
      endpoint: ZAI_ENDPOINT,
      model,
      label: "Z.ai",
      endpointCheck: "fixed",
      apiKey: zaiApiKey() ?? "",
    });
  }

  if (config.provider === "endpoint") {
    return openAiCompatibleAnalyze({
      ...request,
      endpoint: endpointChatUrl(),
      model: config.model,
      label: "LLM-Endpunkt",
      endpointCheck: "server",
      apiKey: endpointApiKey(),
    });
  }

  return geminiAnalyze({ ...request, model: config.model, apiKey: geminiApiKey() ?? "" });
}

/**
 * Z.ai, the custom slot and the own endpoint speak the same API, so they share the code. `endpointCheck`: `fixed` is Z.ai's
 * fixed address, `byok` a user address (full SSRF check), `server` the operator's LLM_BASE_URL (local only in single-instance
 * operation, llm/custom.ts explains the rule). What only concerns Z.ai (the thinking fields, discarding the thinking text)
 * hangs on the address itself (isZaiEndpoint), not on `endpointCheck`.
 */
async function openAiCompatibleAnalyze(
  args: ProviderAnalyzeCall & { endpoint: string; label: string; endpointCheck: "fixed" | "byok" | "server" }
): Promise<AnalysisResult> {
  if (args.endpointCheck === "byok") await assertPublicHttpsUrl(args.endpoint);
  if (args.endpointCheck === "server") await assertServerEndpointUrl(args.endpoint, isSelfHosted());
  const zai = isZaiEndpoint(args.endpoint);

  const res = await fetch(args.endpoint, {
    method: "POST",
    redirect: "error",
    signal: withProviderTimeout(args.signal),
    headers: {
      ...(args.apiKey ? { authorization: `Bearer ${args.apiKey}` } : {}),
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: args.model,
      messages: [
        { role: "system", content: args.system },
        { role: "user", content: openAiParts(args.text, args.images) },
      ],
      max_tokens: args.maxOutputTokens,
      stream: false,
      // GLM otherwise decides itself whether it "thinks", spends the output budget on invisible intermediate steps and ends with an
      // empty content field: off, or minimal for models that always think. Only for Z.ai, there also for a user address; another
      // server does not know these fields and may reject the request.
      ...(zai ? zaiThinkingParams(args.model) : {}),
    }),
  });

  if (!res.ok) await throwProviderError(args.label, res);

  const json = JSON.parse(await readCappedText(res, MAX_RESPONSE_BYTES)) as OpenAiCompatibleResponse;
  // The thinking text is not a facts list: with Z.ai never take it as a replacement for an empty answer.
  return { ...readCompletion(json, args.label, { reasoning: zai ? "drop" : "fallback" }), model: args.model };
}
