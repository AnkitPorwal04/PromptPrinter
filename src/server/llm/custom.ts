import "server-only";

import { assertPublicHttpsUrl, assertServerEndpointUrl } from "@/server/security/url-safety";
import { isSelfHosted } from "@/server/self-hosted";
import {
  CUSTOM_FIRST_CHUNK_TIMEOUT_MS,
  MAX_RESPONSE_BYTES,
  readCappedText,
  readCompletion,
  readOpenAiCompatibleSse,
  streamDeadlines,
  throwProviderError,
  withProviderTimeout,
  type OpenAiCompatibleResponse,
} from "@/server/llm/http";
import { isZaiEndpoint } from "@/server/llm/config";
import { toOpenAiMessages } from "@/server/llm/messages";
import type { LlmResult, ProviderChatCall, ProviderStreamCall } from "@/server/llm/types";

// Every OpenAI-compatible endpoint: the custom slot (BYOK) and the operator's own endpoint (LLM_BASE_URL).

/**
 * Where the address comes from. `byok`: a user entered it, never trustworthy. `server`: the operator set it in the
 * environment (llm/config.ts, endpointChatUrl).
 */
export type EndpointSource = "byok" | "server";

/** The address belongs to a call here. Without `source` the strict check of a user address applies. */
type EndpointTarget = { endpoint: string; source?: EndpointSource };

const LABELS: Record<EndpointSource, string> = { byok: "Custom-Provider", server: "LLM-Endpunkt" };

/**
 * The check before EVERY request, not only when saving. A user address always goes through the full SSRF check (private,
 * loopback and link-local targets, cloud metadata; what url-safety.ts covers and what not is stated there), also in
 * single-instance operation. Only the operator's address may be local in single-instance operation.
 */
function checkEndpoint(endpoint: string, source: EndpointSource): Promise<void> {
  return source === "server" ? assertServerEndpointUrl(endpoint, isSelfHosted()) : assertPublicHttpsUrl(endpoint);
}

/**
 * The request to the endpoint, up to a successful answer. Both callers share this head; they only differ in the body
 * (`stream`) and the evaluation.
 *
 * A redirect would point to an unchecked address again after the check has passed, and a real chat/completions endpoint does
 * not expect one: `redirect: "error"`. Without a key (Ollama, LM Studio) no Authorization header goes along; some servers
 * reject an empty `Bearer`.
 */
async function postChatCompletion(args: {
  endpoint: string;
  apiKey: string;
  signal: AbortSignal;
  body: Record<string, unknown>;
  source: EndpointSource;
}): Promise<Response> {
  await checkEndpoint(args.endpoint, args.source);

  const res = await fetch(args.endpoint, {
    method: "POST",
    redirect: "error",
    signal: args.signal,
    headers: {
      ...(args.apiKey ? { authorization: `Bearer ${args.apiKey}` } : {}),
      "content-type": "application/json",
    },
    body: JSON.stringify(args.body),
  });

  if (!res.ok) await throwProviderError(LABELS[args.source], res, { reportUnparsable: true });
  return res;
}

export async function customComplete({
  endpoint,
  model,
  system,
  messages,
  maxOutputTokens,
  apiKey,
  source = "byok",
}: ProviderChatCall & EndpointTarget): Promise<LlmResult> {
  const res = await postChatCompletion({
    endpoint,
    apiKey,
    signal: withProviderTimeout(),
    body: { model, messages: toOpenAiMessages(system, messages), max_tokens: maxOutputTokens, stream: false },
    source,
  });

  const json = JSON.parse(await readCappedText(res, MAX_RESPONSE_BYTES)) as OpenAiCompatibleResponse;
  return readCompletion(json, LABELS[source]);
}

export async function* customCompleteStream({
  endpoint,
  model,
  system,
  messages,
  maxOutputTokens,
  apiKey,
  signal,
  source = "byok",
  onTruncated,
}: ProviderStreamCall & EndpointTarget): AsyncGenerator<string> {
  const guard = streamDeadlines(signal, CUSTOM_FIRST_CHUNK_TIMEOUT_MS);
  try {
    const res = await postChatCompletion({
      endpoint,
      apiKey,
      signal: guard.signal,
      body: { model, messages: toOpenAiMessages(system, messages), max_tokens: maxOutputTokens, stream: true },
      source,
    });
    if (!res.body) throw new Error(`${LABELS[source]} hat keinen Antwort-Stream geliefert.`);

    const events = readOpenAiCompatibleSse(res.body, undefined, {
      label: LABELS[source],
      requireFinishReason: isZaiEndpoint(endpoint),
      onTruncated,
    });
    for await (const chunk of events) {
      guard.received();
      yield chunk;
      guard.awaiting();
    }
  } finally {
    guard.stop();
  }
}
