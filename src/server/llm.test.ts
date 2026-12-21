import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  analyzeComplete,
  chatComplete,
  chatCompleteStream,
  llmConfig,
  LlmEmptyReplyError,
  classifyLlmFailure,
  toAnthropicMessages,
  toGeminiContents,
  toOpenAiSdkMessages,
  zaiModelFor,
  ZAI_FIRST_CHUNK_TIMEOUT_MS,
} from "@/server/llm";
import { __resetServerBreakerForTests } from "@/server/llm-failover";

// customComplete (the 'custom' BYOK provider) resolves its endpoint through
// url-safety.ts's SSRF check before every fetch; stub DNS to a public address
// by default so the existing custom-provider tests below don't depend on real
// network resolution. Tests that specifically exercise the SSRF guard
// override this per-case.
const lookupMock = vi.fn<(...args: unknown[]) => Promise<{ address: string; family: number }[]>>(
  async () => [{ address: "93.184.216.34", family: 4 }]
);
vi.mock("node:dns", () => ({
  promises: { lookup: (...args: unknown[]) => lookupMock(...args) },
}));

// The Gemini SDK is replaced here: the failover test below needs a fallback provider that answers or not, without a network.
// Otherwise this file does not touch the SDK (the SDK providers are deliberately not tested at this level).
const geminiMocks = vi.hoisted(() => ({
  generateContentStream: vi.fn(),
  generateContent: vi.fn(),
}));
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = {
      generateContentStream: (...args: unknown[]) => geminiMocks.generateContentStream(...args),
      generateContent: (...args: unknown[]) => geminiMocks.generateContent(...args),
    };
  },
}));

// llmConfig reads process.env at call time, so stubbing per test is enough,
// no module re-import dance needed.
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  lookupMock.mockClear();
});

function mockResponse(status: number, bodyText: string): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: "",
    text: async () => bodyText,
    json: async () => JSON.parse(bodyText),
  } as unknown as Response;
}

const OK_BODY = JSON.stringify({ choices: [{ message: { content: "ok" } }] });

describe("llmConfig", () => {
  it("returns null when no provider key is set", () => {
    vi.stubEnv("ZAI_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY", "");
    expect(llmConfig()).toBeNull();
  });

  it("prefers Z.ai when its key is set", () => {
    vi.stubEnv("ZAI_API_KEY", "test-key");
    vi.stubEnv("GEMINI_API_KEY", "also-set");
    expect(llmConfig()).toEqual({ provider: "zai", model: "glm-4.5-air" });
  });

  it("honors the ZAI_MODEL override", () => {
    vi.stubEnv("ZAI_API_KEY", "test-key");
    vi.stubEnv("ZAI_MODEL", "glm-5.2");
    expect(llmConfig()).toEqual({ provider: "zai", model: "glm-5.2" });
  });

  it("falls back to Gemini when only its key is set", () => {
    vi.stubEnv("ZAI_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY", "gem-key");
    expect(llmConfig()).toEqual({ provider: "gemini", model: "gemini-3.5-flash" });
  });
});

// BYOK's "custom" provider, any OpenAI-compatible endpoint the user names
// themselves (Z.ai, DeepSeek, Groq, OpenRouter, …). No server key involved;
// the endpoint/model/key all come from the override.
describe("chatComplete: custom BYOK override", () => {
  it("posts to the user's own endpoint and model, with their key", async () => {
    let capturedUrl = "";
    let capturedInit: RequestInit = {};
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      capturedUrl = url;
      capturedInit = init;
      return mockResponse(200, OK_BODY);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await chatComplete({
      system: "sys",
      messages: [{ role: "user", content: "hi" }],
      override: {
        provider: "custom",
        apiKey: "user-key",
        baseUrl: "https://api.z.ai/api/paas/v4/chat/completions",
        model: "glm-4.6",
      },
    });

    expect(result.text).toBe("ok");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(capturedUrl).toBe("https://api.z.ai/api/paas/v4/chat/completions");
    expect((capturedInit.headers as Record<string, string>).authorization).toBe("Bearer user-key");
    const body = JSON.parse(capturedInit.body as string);
    expect(body.model).toBe("glm-4.6");
    expect(body.thinking).toBeUndefined();
  });

  it("throws LlmEmptyReplyError when the endpoint returns no content", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => mockResponse(200, JSON.stringify({ choices: [{ message: {} }] })))
    );

    await expect(
      chatComplete({
        system: "sys",
        messages: [{ role: "user", content: "hi" }],
        override: {
          provider: "custom",
          apiKey: "user-key",
          baseUrl: "https://example.test/v1/chat/completions",
          model: "some-model",
        },
      })
    ).rejects.toBeInstanceOf(LlmEmptyReplyError);
  });

  it("surfaces the provider's error message on a non-2xx response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        mockResponse(401, JSON.stringify({ error: { message: "invalid api key" } }))
      )
    );

    await expect(
      chatComplete({
        system: "sys",
        messages: [{ role: "user", content: "hi" }],
        override: {
          provider: "custom",
          apiKey: "bad-key",
          baseUrl: "https://example.test/v1/chat/completions",
          model: "some-model",
        },
      })
    ).rejects.toThrow("invalid api key");
  });

  // SSRF guard (url-safety.ts): a custom baseUrl is attacker-controlled, so
  // it's checked before every fetch, not only when it's first saved.
  it("refuses a baseUrl that resolves to a private/metadata address, without ever fetching", async () => {
    lookupMock.mockResolvedValueOnce([{ address: "169.254.169.254", family: 4 }]);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      chatComplete({
        system: "sys",
        messages: [{ role: "user", content: "hi" }],
        override: {
          provider: "custom",
          apiKey: "user-key",
          baseUrl: "https://sneaky.example/v1/chat/completions",
          model: "some-model",
        },
      })
    ).rejects.toThrow("nicht erlaubt");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a non-https baseUrl, without ever fetching", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      chatComplete({
        system: "sys",
        messages: [{ role: "user", content: "hi" }],
        override: {
          provider: "custom",
          apiKey: "user-key",
          baseUrl: "http://example.com/v1/chat/completions",
          model: "some-model",
        },
      })
    ).rejects.toThrow("Nur https://");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not leak an unparsed response body into the thrown error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => mockResponse(500, "iam-role-credentials-secret-payload"))
    );

    let caught: unknown;
    try {
      await chatComplete({
        system: "sys",
        messages: [{ role: "user", content: "hi" }],
        override: {
          provider: "custom",
          apiKey: "user-key",
          baseUrl: "https://example.test/v1/chat/completions",
          model: "some-model",
        },
      });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).not.toContain("iam-role-credentials-secret-payload");
  });

  // Outbound-fetch hardening (4.3): an arbitrary user-supplied endpoint gets
  // a request timeout and a response-size cap Z.ai's own fixed endpoint
  // doesn't need, see the block comment above customComplete in llm.ts.
  it("attaches an AbortSignal to the custom provider's fetch call", async () => {
    let capturedSignal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        capturedSignal = init.signal as AbortSignal;
        return mockResponse(200, OK_BODY);
      })
    );

    await chatComplete({
      system: "sys",
      messages: [{ role: "user", content: "hi" }],
      override: {
        provider: "custom",
        apiKey: "user-key",
        baseUrl: "https://example.test/v1/chat/completions",
        model: "some-model",
      },
    });

    expect(capturedSignal).toBeInstanceOf(AbortSignal);
  });

  it("throws once the custom provider's response exceeds the size cap", async () => {
    // Content doesn't need to be valid JSON, the byte cap is checked on raw
    // chunks as they arrive, before any parsing.
    const oversized = new Uint8Array(2_000_001).fill(32);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(oversized);
        controller.close();
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, statusText: "", body: stream, text: async () => "" }))
    );

    await expect(
      chatComplete({
        system: "sys",
        messages: [{ role: "user", content: "hi" }],
        override: {
          provider: "custom",
          apiKey: "user-key",
          baseUrl: "https://example.test/v1/chat/completions",
          model: "some-model",
        },
      })
    ).rejects.toThrow("überschreitet das Limit");
  });
});

// chatCompleteStream, /api/chat's streaming path. Only the fetch-based Z.ai/
// custom providers are covered here, mirroring chatComplete's own testing
// boundary above: the SDK-based providers (Anthropic/OpenAI/Gemini) aren't
// unit-tested at this layer either way, streaming or not.
function sseBody(...dataLines: string[]): string {
  return dataLines.map((d) => `data: ${d}\n\n`).join("");
}

function streamResponse(status: number, body: string): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(body));
      controller.close();
    },
  });
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: "",
    body: stream,
    text: async () => body,
  } as unknown as Response;
}

async function collectStream(gen: AsyncGenerator<string>): Promise<string> {
  let out = "";
  for await (const chunk of gen) out += chunk;
  return out;
}

describe("chatCompleteStream", () => {
  it("yields delta text chunks from Z.ai and stops at [DONE]", async () => {
    vi.stubEnv("ZAI_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        streamResponse(
          200,
          sseBody(
            JSON.stringify({ choices: [{ delta: { content: "Hallo " } }] }),
            JSON.stringify({ choices: [{ delta: { content: "Welt" } }] }),
            "[DONE]"
          )
        )
      )
    );

    const text = await collectStream(
      chatCompleteStream({ system: "sys", messages: [{ role: "user", content: "hi" }] })
    );
    expect(text).toBe("Hallo Welt");
  });

  it("sends stream: true and thinking disabled in the Z.ai request body", async () => {
    vi.stubEnv("ZAI_API_KEY", "test-key");
    let capturedBody = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        capturedBody = init.body as string;
        return streamResponse(200, sseBody("[DONE]"));
      })
    );

    await collectStream(
      chatCompleteStream({ system: "sys", messages: [{ role: "user", content: "hi" }] })
    );
    const body = JSON.parse(capturedBody);
    expect(body.stream).toBe(true);
    expect(body.thinking).toEqual({ type: "disabled" });
  });

  it("throws before streaming when Z.ai responds with a non-2xx status", async () => {
    vi.stubEnv("ZAI_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        streamResponse(401, JSON.stringify({ error: { message: "invalid api key" } }))
      )
    );

    await expect(
      collectStream(chatCompleteStream({ system: "sys", messages: [{ role: "user", content: "hi" }] }))
    ).rejects.toThrow("invalid api key");
  });

  it("streams the custom BYOK endpoint the same OpenAI-compatible way", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        streamResponse(200, sseBody(JSON.stringify({ choices: [{ delta: { content: "ok" } }] }), "[DONE]"))
      )
    );

    const text = await collectStream(
      chatCompleteStream({
        system: "sys",
        messages: [{ role: "user", content: "hi" }],
        override: {
          provider: "custom",
          apiKey: "user-key",
          baseUrl: "https://example.test/v1/chat/completions",
          model: "some-model",
        },
      })
    );
    expect(text).toBe("ok");
  });

  it("still applies the SSRF guard to the custom endpoint when streaming", async () => {
    lookupMock.mockResolvedValueOnce([{ address: "169.254.169.254", family: 4 }]);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      collectStream(
        chatCompleteStream({
          system: "sys",
          messages: [{ role: "user", content: "hi" }],
          override: {
            provider: "custom",
            apiKey: "user-key",
            baseUrl: "https://sneaky.example/v1/chat/completions",
            model: "some-model",
          },
        })
      )
    ).rejects.toThrow("nicht erlaubt");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("merges the caller's own abort signal into the custom endpoint's fetch call", async () => {
    let capturedSignal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        capturedSignal = init.signal as AbortSignal;
        return streamResponse(200, sseBody("[DONE]"));
      })
    );
    const controller = new AbortController();
    controller.abort();

    await collectStream(
      chatCompleteStream({
        system: "sys",
        messages: [{ role: "user", content: "hi" }],
        signal: controller.signal,
        override: {
          provider: "custom",
          apiKey: "user-key",
          baseUrl: "https://example.test/v1/chat/completions",
          model: "some-model",
        },
      })
    );

    // A merged signal (AbortSignal.any) reports aborted once either source
    // does, confirming the caller's own signal actually made it into the
    // fetch call, not just the fixed timeout.
    expect(capturedSignal?.aborted).toBe(true);
  });

  it("throws once the custom endpoint's streamed response exceeds the size cap", async () => {
    const oversized = new Uint8Array(2_000_001).fill(32);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(oversized);
        controller.close();
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, statusText: "", body: stream, text: async () => "" }))
    );

    await expect(
      collectStream(
        chatCompleteStream({
          system: "sys",
          messages: [{ role: "user", content: "hi" }],
          override: {
            provider: "custom",
            apiKey: "user-key",
            baseUrl: "https://example.test/v1/chat/completions",
            model: "some-model",
          },
        })
      )
    ).rejects.toThrow("überschreitet das Limit");
  });
});

// Images in the chat (attachments). Each provider path translates a message's images into its own form; without images
// everything stays byte-exact as before (the plain string form).
describe("chat messages with images", () => {
  const image = { mediaType: "image/png", base64: "QUJD" };
  const withImage = [
    { role: "user" as const, content: "Bau das nach", images: [image] },
  ];

  describe("zaiModelFor", () => {
    it("keeps the cheap text model while no image is in the history", () => {
      expect(zaiModelFor("glm-4.5-air", [{ role: "user", content: "hi" }])).toBe("glm-4.5-air");
    });

    it("switches to the vision model for a turn that carries an image", () => {
      expect(zaiModelFor("glm-4.5-air", withImage)).toBe("glm-4.6v");
    });

    it("looks at the whole history, not just the newest message", () => {
      expect(
        zaiModelFor("glm-4.5-air", [
          ...withImage,
          { role: "assistant", content: "Alles klar" },
          { role: "user", content: "Und jetzt dunkel" },
        ])
      ).toBe("glm-4.6v");
    });

    it("honors the ZAI_VISION_MODEL override", () => {
      vi.stubEnv("ZAI_VISION_MODEL", "glm-4.5v");
      expect(zaiModelFor("glm-4.5-air", withImage)).toBe("glm-4.5v");
    });
  });

  it("sends Z.ai the vision model and the image as an image_url data URI", async () => {
    vi.stubEnv("ZAI_API_KEY", "test-key");
    let capturedBody = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        capturedBody = init.body as string;
        return streamResponse(200, sseBody("[DONE]"));
      })
    );

    await collectStream(chatCompleteStream({ system: "sys", messages: withImage }));
    const body = JSON.parse(capturedBody);
    expect(body.model).toBe("glm-4.6v");
    expect(body.messages[0]).toEqual({ role: "system", content: "sys" });
    expect(body.messages[1]).toEqual({
      role: "user",
      content: [
        { type: "text", text: "Bau das nach" },
        { type: "image_url", image_url: { url: "data:image/png;base64,QUJD" } },
      ],
    });
  });

  it("stays on the text model, with plain string content, when no image is attached", async () => {
    vi.stubEnv("ZAI_API_KEY", "test-key");
    let capturedBody = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        capturedBody = init.body as string;
        return streamResponse(200, sseBody("[DONE]"));
      })
    );

    await collectStream(
      chatCompleteStream({ system: "sys", messages: [{ role: "user", content: "hi" }] })
    );
    const body = JSON.parse(capturedBody);
    expect(body.model).toBe("glm-4.5-air");
    expect(body.messages[1]).toEqual({ role: "user", content: "hi" });
  });

  it("sends the custom endpoint the same image_url form, with the user's own model", async () => {
    let capturedBody = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        capturedBody = init.body as string;
        return streamResponse(200, sseBody("[DONE]"));
      })
    );

    await collectStream(
      chatCompleteStream({
        system: "sys",
        messages: withImage,
        override: {
          provider: "custom",
          apiKey: "user-key",
          baseUrl: "https://example.test/v1/chat/completions",
          model: "my-vision-model",
        },
      })
    );
    const body = JSON.parse(capturedBody);
    // The custom slot keeps ITS model: only the user knows whether it sees images.
    expect(body.model).toBe("my-vision-model");
    expect(body.messages[1].content).toEqual([
      { type: "text", text: "Bau das nach" },
      { type: "image_url", image_url: { url: "data:image/png;base64,QUJD" } },
    ]);
  });

  describe("toOpenAiSdkMessages", () => {
    it("puts the system prompt first and leaves text-only messages as strings", () => {
      expect(
        toOpenAiSdkMessages("sys", [
          { role: "user", content: "hi" },
          { role: "assistant", content: "hallo" },
        ])
      ).toEqual([
        { role: "system", content: "sys" },
        { role: "user", content: "hi" },
        { role: "assistant", content: "hallo" },
      ]);
    });

    it("turns images into image_url parts after the text", () => {
      expect(toOpenAiSdkMessages("sys", withImage)[1]).toEqual({
        role: "user",
        content: [
          { type: "text", text: "Bau das nach" },
          { type: "image_url", image_url: { url: "data:image/png;base64,QUJD" } },
        ],
      });
    });
  });

  describe("toGeminiContents", () => {
    it("maps roles and keeps text-only parts as before", () => {
      expect(
        toGeminiContents([
          { role: "user", content: "hi" },
          { role: "assistant", content: "hallo" },
        ])
      ).toEqual([
        { role: "user", parts: [{ text: "hi" }] },
        { role: "model", parts: [{ text: "hallo" }] },
      ]);
    });

    it("adds each image as inlineData next to the text", () => {
      expect(toGeminiContents(withImage)[0].parts).toEqual([
        { text: "Bau das nach" },
        { inlineData: { mimeType: "image/png", data: "QUJD" } },
      ]);
    });
  });

  describe("toAnthropicMessages", () => {
    it("keeps text-only messages as plain strings", () => {
      expect(toAnthropicMessages([{ role: "user", content: "hi" }])).toEqual([
        { role: "user", content: "hi" },
      ]);
    });

    it("puts the images before the text, as base64 blocks", () => {
      expect(toAnthropicMessages(withImage)[0]).toEqual({
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/png", data: "QUJD" } },
          { type: "text", text: "Bau das nach" },
        ],
      });
    });
  });
});

// QA finding U-4: /api/chat used to embed err.message straight into the
// client-visible detail, leaking raw provider text ("Z.ai 429: Rate limit
// exceeded for model glm-4.5-air"). classifyLlmFailure buckets whatever was
// thrown so the route can map it to German text instead, without the model/
// provider ever reaching the client.
describe("classifyLlmFailure", () => {
  it("buckets an empty reply as 'empty'", () => {
    expect(classifyLlmFailure(new LlmEmptyReplyError("Z.ai"))).toBe("empty");
  });

  it("buckets this file's own '<Provider> 429: ...' shape as rate_limited", () => {
    expect(classifyLlmFailure(new Error("Z.ai 429: Rate limit exceeded for model glm-4.5-air"))).toBe(
      "rate_limited"
    );
  });

  it("buckets 401/403 as auth", () => {
    expect(classifyLlmFailure(new Error("Custom-Provider 401: invalid_api_key"))).toBe("auth");
    expect(classifyLlmFailure(new Error("Custom-Provider 403: forbidden"))).toBe("auth");
  });

  it("buckets a 5xx status as unavailable", () => {
    expect(classifyLlmFailure(new Error("Z.ai 503: upstream overloaded"))).toBe("unavailable");
  });

  it("reads a numeric .status off an SDK-style error object (Anthropic/OpenAI shape)", () => {
    expect(classifyLlmFailure({ status: 429, message: "rate limited" })).toBe("rate_limited");
  });

  it("buckets a timeout message as unavailable", () => {
    expect(classifyLlmFailure(new Error("The operation timed out"))).toBe("unavailable");
  });

  it("falls back to unknown for anything unrecognized, rather than guessing", () => {
    expect(classifyLlmFailure(new Error("something odd happened"))).toBe("unknown");
    expect(classifyLlmFailure("not even an Error")).toBe("unknown");
  });
});

// ─── Retry on transient provider errors (llm-retry.ts) ──────────────────────
// The rules themselves (what is retried, how long to wait) are checked by llm-retry.test.ts. Here the point is that they hang
// on the real call paths: Z.ai and the custom slot via fetch, streaming and not. Fake timers, so a test does not wait real seconds.
describe("transient provider failures", () => {
  const message = [{ role: "user" as const, content: "hi" }];
  const custom = {
    provider: "custom" as const,
    apiKey: "k",
    baseUrl: "https://example.test/v1/chat/completions",
    model: "some-model",
  };

  function helloStream(): Response {
    return streamResponse(
      200,
      sseBody(JSON.stringify({ choices: [{ delta: { content: "Hallo" } }] }), "[DONE]")
    );
  }

  /** A stream that delivers a chunk of text and then breaks off, like a cut connection. */
  function droppedStream(): Response {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(sseBody(JSON.stringify({ choices: [{ delta: { content: "Hallo " } }] })))
        );
      },
      pull(controller) {
        controller.error(new TypeError("terminated"));
      },
    });
    return { ok: true, status: 200, statusText: "", body, text: async () => "" } as unknown as Response;
  }

  it("streams: a 503 before the first word is retried and the reply still arrives", async () => {
    vi.useFakeTimers();
    vi.stubEnv("ZAI_API_KEY", "test-key");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(streamResponse(503, JSON.stringify({ error: { message: "overloaded" } })))
      .mockResolvedValueOnce(helloStream());
    vi.stubGlobal("fetch", fetchMock);

    const result = collectStream(chatCompleteStream({ system: "sys", messages: message }));
    await vi.runAllTimersAsync();

    await expect(result).resolves.toBe("Hallo");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("streams: tells the caller before it waits, so the browser can say it takes longer", async () => {
    vi.useFakeTimers();
    vi.stubEnv("ZAI_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(streamResponse(502, "{}"))
        .mockResolvedValueOnce(helloStream())
    );
    const onRetry = vi.fn();

    const result = collectStream(chatCompleteStream({ system: "sys", messages: message, onRetry }));
    await vi.runAllTimersAsync();
    await result;

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledWith(
      expect.objectContaining({ failedAttempt: 1, maxAttempts: 3, reason: "http_502" })
    );
  });

  it("streams: waits as long as the provider's Retry-After says", async () => {
    vi.useFakeTimers();
    vi.stubEnv("ZAI_API_KEY", "test-key");
    const limited = {
      ...streamResponse(429, JSON.stringify({ error: { message: "Rate limit reached" } })),
      headers: new Headers({ "retry-after": "2" }),
    } as unknown as Response;
    const fetchMock = vi.fn().mockResolvedValueOnce(limited).mockResolvedValueOnce(helloStream());
    vi.stubGlobal("fetch", fetchMock);

    const result = collectStream(chatCompleteStream({ system: "sys", messages: message }));
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    await expect(result).resolves.toBe("Hallo");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("streams: retries a dropped connection (fetch failed)", async () => {
    vi.useFakeTimers();
    vi.stubEnv("ZAI_API_KEY", "test-key");
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(helloStream());
    vi.stubGlobal("fetch", fetchMock);

    const result = collectStream(chatCompleteStream({ system: "sys", messages: message }));
    await vi.runAllTimersAsync();

    await expect(result).resolves.toBe("Hallo");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("streams: gives up after three attempts and keeps the provider's status for the failure bucket", async () => {
    vi.useFakeTimers();
    vi.stubEnv("ZAI_API_KEY", "test-key");
    const fetchMock = vi.fn(async () => streamResponse(503, "{}"));
    vi.stubGlobal("fetch", fetchMock);

    const result = collectStream(chatCompleteStream({ system: "sys", messages: message })).catch(
      (e) => e
    );
    await vi.runAllTimersAsync();
    const err = await result;

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(classifyLlmFailure(err)).toBe("unavailable");
  });

  it("streams: does not retry a rejected key, the user sees the message at once", async () => {
    vi.stubEnv("ZAI_API_KEY", "test-key");
    const fetchMock = vi.fn(async () =>
      streamResponse(401, JSON.stringify({ error: { message: "invalid api key" } }))
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      collectStream(chatCompleteStream({ system: "sys", messages: message }))
    ).rejects.toThrow("invalid api key");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("streams: does not start over once a word has arrived", async () => {
    vi.useFakeTimers();
    vi.stubEnv("ZAI_API_KEY", "test-key");
    const fetchMock = vi.fn(async () => droppedStream());
    vi.stubGlobal("fetch", fetchMock);

    const received: string[] = [];
    const run = (async () => {
      for await (const chunk of chatCompleteStream({ system: "sys", messages: message })) {
        received.push(chunk);
      }
    })().catch((e) => e);
    await vi.runAllTimersAsync();
    const err = await run;

    // A second attempt would have put "Hallo " in front once more.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(received).toEqual(["Hallo "]);
    expect(err).toBeInstanceOf(TypeError);
  });

  it("one-off call: retries a 502 on the custom endpoint", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(mockResponse(502, JSON.stringify({ error: { message: "bad gateway" } })))
      .mockResolvedValueOnce(mockResponse(200, OK_BODY));
    vi.stubGlobal("fetch", fetchMock);

    const result = chatComplete({ system: "sys", messages: message, override: custom });
    await vi.runAllTimersAsync();

    await expect(result).resolves.toMatchObject({ text: "ok" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("one-off call: a wrong key still fails on the first try", async () => {
    const fetchMock = vi.fn(async () =>
      mockResponse(401, JSON.stringify({ error: { message: "invalid api key" } }))
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      chatComplete({ system: "sys", messages: message, override: custom })
    ).rejects.toThrow("invalid api key");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not wait for an exhausted balance, even though it comes as a 429", async () => {
    vi.stubEnv("ZAI_API_KEY", "test-key");
    const fetchMock = vi.fn(async () =>
      streamResponse(429, JSON.stringify({ error: { message: "Insufficient balance. Please recharge." } }))
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      collectStream(chatCompleteStream({ system: "sys", messages: message }))
    ).rejects.toThrow("Insufficient balance");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

// Switching to Gemini on a Z.ai outage. The rules themselves (what an outage is, the circuit breaker, the budget) are checked
// by llm-failover.test.ts; here the point is that llm.ts connects them at the right places: only with both keys, never for
// BYOK, with real provider answers.
describe("Failover auf Gemini", () => {
  const message = [{ role: "user" as const, content: "hi" }];
  const custom = {
    provider: "custom" as const,
    apiKey: "k",
    baseUrl: "https://example.test/v1/chat/completions",
    model: "some-model",
  };

  beforeEach(() => {
    __resetServerBreakerForTests();
    geminiMocks.generateContentStream.mockReset();
    geminiMocks.generateContent.mockReset();
    geminiMocks.generateContentStream.mockImplementation(async () =>
      (async function* () {
        yield { text: "Gemini " };
        yield { text: "antwortet" };
      })()
    );
  });

  function bothKeys() {
    vi.stubEnv("ZAI_API_KEY", "zai-key");
    vi.stubEnv("GEMINI_API_KEY", "gemini-key");
  }

  /** A Z.ai that never answers and only reacts to an abort, like a hanging provider. */
  function hangingFetch() {
    return vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
        })
    );
  }

  it("ein Z.ai-Ausfall nach den drei Versuchen liefert die Antwort von Gemini", async () => {
    vi.useFakeTimers();
    bothKeys();
    const fetchMock = vi.fn(async () => streamResponse(503, JSON.stringify({ error: { message: "overloaded" } })));
    vi.stubGlobal("fetch", fetchMock);
    const providers: string[] = [];

    const result = collectStream(
      chatCompleteStream({ system: "sys", messages: message, onProvider: (p) => providers.push(p) })
    );
    await vi.runAllTimersAsync();

    await expect(result).resolves.toBe("Gemini antwortet");
    expect(fetchMock).toHaveBeenCalledTimes(3); // first the attempts at Z.ai, then the switch
    expect(providers).toEqual(["zai", "gemini"]);
    expect(geminiMocks.generateContentStream).toHaveBeenCalledTimes(1);
    expect(geminiMocks.generateContentStream.mock.calls[0][0]).toMatchObject({
      model: "gemini-3.5-flash",
    });
  });

  it("ein falscher Z.ai-Key schaltet NICHT um, der Fehler kommt sofort an", async () => {
    bothKeys();
    const fetchMock = vi.fn(async () =>
      streamResponse(401, JSON.stringify({ error: { message: "invalid api key" } }))
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(collectStream(chatCompleteStream({ system: "sys", messages: message }))).rejects.toThrow(
      "invalid api key"
    );
    expect(geminiMocks.generateContentStream).not.toHaveBeenCalled();
  });

  it("ein BYOK-Zug landet nie auf dem Gemini-Konto des Betreibers, auch bei einem Ausfall", async () => {
    vi.useFakeTimers();
    bothKeys();
    vi.stubGlobal("fetch", vi.fn(async () => streamResponse(503, "{}")));
    const onProvider = vi.fn();

    const result = collectStream(
      chatCompleteStream({ system: "sys", messages: message, override: custom, onProvider })
    ).catch((e) => e);
    await vi.runAllTimersAsync();

    expect(classifyLlmFailure(await result)).toBe("unavailable");
    expect(geminiMocks.generateContentStream).not.toHaveBeenCalled();
    expect(onProvider).not.toHaveBeenCalled();
  });

  it("ohne Gemini-Key gibt es nichts, auf das umzuschalten waere", async () => {
    vi.useFakeTimers();
    vi.stubEnv("ZAI_API_KEY", "zai-key");
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubGlobal("fetch", vi.fn(async () => streamResponse(503, "{}")));

    const result = collectStream(chatCompleteStream({ system: "sys", messages: message })).catch((e) => e);
    await vi.runAllTimersAsync();

    expect(classifyLlmFailure(await result)).toBe("unavailable");
    expect(geminiMocks.generateContentStream).not.toHaveBeenCalled();
  });

  it("ein haengendes Z.ai wird nach 30 Sekunden ohne erstes Textstueck aufgegeben und Gemini antwortet", async () => {
    vi.useFakeTimers();
    bothKeys();
    const fetchMock = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);

    const result = collectStream(chatCompleteStream({ system: "sys", messages: message }));
    await vi.advanceTimersByTimeAsync(ZAI_FIRST_CHUNK_TIMEOUT_MS - 1);
    expect(geminiMocks.generateContentStream).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);

    await expect(result).resolves.toBe("Gemini antwortet");
    // A time limit is not retried: each attempt would otherwise cost 30 seconds again.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("ohne Ausweich-Anbieter endet das haengende Z.ai mit einem Zeitlimit-Fehler statt nach Minuten", async () => {
    vi.useFakeTimers();
    vi.stubEnv("ZAI_API_KEY", "zai-key");
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubGlobal("fetch", hangingFetch());

    const result = collectStream(chatCompleteStream({ system: "sys", messages: message })).catch((e) => e);
    await vi.advanceTimersByTimeAsync(ZAI_FIRST_CHUNK_TIMEOUT_MS + 1);

    const err = await result;
    expect(err).toBeInstanceOf(DOMException);
    expect((err as DOMException).name).toBe("TimeoutError");
    expect(classifyLlmFailure(err)).toBe("unavailable");
  });

  it("der Abbruch des Nutzers ist kein Zeitlimit und schaltet nicht auf Gemini um", async () => {
    vi.useFakeTimers();
    bothKeys();
    vi.stubGlobal("fetch", hangingFetch());
    const controller = new AbortController();

    const result = collectStream(
      chatCompleteStream({ system: "sys", messages: message, signal: controller.signal })
    ).catch((e) => e);
    await vi.advanceTimersByTimeAsync(1000);
    controller.abort();
    const err = await result;

    expect((err as Error).name).toBe("AbortError");
    expect(geminiMocks.generateContentStream).not.toHaveBeenCalled();
  });

  it("das Zeitlimit endet mit dem ersten Textstueck: eine lange, stetige Antwort ist kein Ausfall", async () => {
    vi.useFakeTimers();
    vi.stubEnv("ZAI_API_KEY", "zai-key");
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        streamResponse(200, sseBody(JSON.stringify({ choices: [{ delta: { content: "Hallo" } }] }), "[DONE]"))
      )
    );

    const text = await collectStream(chatCompleteStream({ system: "sys", messages: message }));

    expect(text).toBe("Hallo");
    // No timer is left over that would later abort a running stream.
    expect(vi.getTimerCount()).toBe(0);
  });

  it("die Projekt-Analyse schaltet ebenfalls um und nennt das Modell, das wirklich geantwortet hat", async () => {
    vi.useFakeTimers();
    bothKeys();
    vi.stubGlobal("fetch", vi.fn(async () => mockResponse(503, "{}")));
    geminiMocks.generateContent.mockResolvedValue({
      text: "Fakten von Gemini",
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
    });

    const result = analyzeComplete({ system: "sys", text: "quellen" });
    await vi.runAllTimersAsync();

    await expect(result).resolves.toMatchObject({ text: "Fakten von Gemini", model: "gemini-3.5-flash" });
  });
});

// A line break picked up when pasting behind the key made the Authorization header invalid (fetch throws). The Z.ai stream
// sends the key without whitespace.
describe("Z.ai-Schlüssel mit Leerraum", () => {
  const message = [{ role: "user" as const, content: "hi" }];

  it("chatCompleteStream schickt ihn ohne Leerraum als Bearer", async () => {
    vi.stubEnv("ZAI_API_KEY", " zk \n");
    const fetchMock = vi.fn(async () => streamResponse(200, sseBody("[DONE]")));
    vi.stubGlobal("fetch", fetchMock);

    await collectStream(chatCompleteStream({ system: "sys", messages: message }));

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer zk");
  });

  it("chatCompleteStream schickt ein leer gesetztes ZAI_MODEL nie als leeres Modell", async () => {
    vi.stubEnv("ZAI_API_KEY", "zk");
    vi.stubEnv("ZAI_MODEL", "");
    const fetchMock = vi.fn(async () => streamResponse(200, sseBody("[DONE]")));
    vi.stubGlobal("fetch", fetchMock);

    await collectStream(chatCompleteStream({ system: "sys", messages: message }));

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string).model).toBe("glm-4.5-air");
  });
});
