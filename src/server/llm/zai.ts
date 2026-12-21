import "server-only";

import { ZAI_ENDPOINT, zaiApiKey, zaiThinkingParams } from "@/server/llm/config";
import { readOpenAiCompatibleSse, streamDeadlines, throwProviderError } from "@/server/llm/http";
import { toOpenAiMessages } from "@/server/llm/messages";
import type { ProviderStreamCall } from "@/server/llm/types";

// Z.ai, the server default (OpenAI-compatible chat/completions). Only the stream: a turn without an own key always runs as
// a stream; the non-streamed analysis is in analyze.ts.

/**
 * How long Z.ai may take up to the FIRST chunk of text.
 *
 * A hanging provider that neither answers nor closes the connection would otherwise block the turn up to the route's
 * maxDuration (300 seconds), and neither retry nor failover would ever see an error. glm-4.5-air usually delivers the first
 * chunk in a few seconds (thinking is switched off); 30 seconds is generous enough for a long project context or an image
 * and short enough that a dead provider does not cost the whole wait. After that the idle deadline applies (streamDeadlines
 * in http.ts); the total limit counts for the whole turn (turnDeadline).
 */
export const ZAI_FIRST_CHUNK_TIMEOUT_MS = 30_000;

/** Without `apiKey`: Z.ai only runs on the server key, which the function fetches itself (zaiApiKey). */
export async function* zaiCompleteStream({
  model,
  system,
  messages,
  maxOutputTokens,
  signal,
  onTruncated,
}: Omit<ProviderStreamCall, "apiKey">): AsyncGenerator<string> {
  const guard = streamDeadlines(signal, ZAI_FIRST_CHUNK_TIMEOUT_MS);
  try {
    const res = await fetch(ZAI_ENDPOINT, {
      method: "POST",
      signal: guard.signal,
      headers: {
        authorization: `Bearer ${zaiApiKey()}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: toOpenAiMessages(system, messages),
        max_tokens: maxOutputTokens,
        stream: true,
        // GLM otherwise decides itself whether it "thinks": for a turn the user is waiting on, that only costs time and output
        // budget. Off, or as little as possible for models that always think.
        ...zaiThinkingParams(model),
      }),
    });

    // Error texts are JSON with error.message; if the form is missing, trimmed raw text goes on, so a proxy's HTML page does not
    // flood the message.
    if (!res.ok) await throwProviderError("Z.ai", res, { rawFallbackChars: 300 });
    if (!res.body) throw new Error("Z.ai hat keinen Antwort-Stream geliefert.");

    const events = readOpenAiCompatibleSse(res.body, undefined, {
      reasoning: "drop",
      label: "Z.ai",
      requireFinishReason: true,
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
