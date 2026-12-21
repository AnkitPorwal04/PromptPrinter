import "server-only";

import type Anthropic from "@anthropic-ai/sdk";
import type OpenAI from "openai";
import type { AnalysisImage, LlmMessage } from "@/server/llm/types";

// What a history looks like for each provider, including images.

function imageDataUrl(image: AnalysisImage): string {
  return `data:${image.mediaType};base64,${image.base64}`;
}

/** History for Z.ai and the custom slot (OpenAI-compatible JSON). */
export function toOpenAiMessages(system: string, messages: readonly LlmMessage[]) {
  return [
    { role: "system" as const, content: system },
    ...messages.map((m) => ({
      role: m.role,
      // Without images the plain string form, see openAiParts.
      content: m.images?.length ? openAiParts(m.content, m.images) : m.content,
    })),
  ];
}

/** History for the OpenAI SDK (strictly typed, image parts only on user messages). */
export function toOpenAiSdkMessages(
  system: string,
  messages: readonly LlmMessage[]
): OpenAI.Chat.ChatCompletionMessageParam[] {
  return [
    { role: "system", content: system },
    ...messages.map((m): OpenAI.Chat.ChatCompletionMessageParam => {
      if (m.role === "user" && m.images?.length) {
        return {
          role: "user",
          content: [
            { type: "text", text: m.content },
            ...m.images.map((image) => ({
              type: "image_url" as const,
              image_url: { url: imageDataUrl(image) },
            })),
          ],
        };
      }
      return { role: m.role, content: m.content };
    }),
  ];
}

/** History for Gemini: images as inlineData next to the text. */
export function toGeminiContents(messages: readonly LlmMessage[]) {
  return messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [
      { text: m.content },
      ...(m.images ?? []).map((image) => ({
        inlineData: { mimeType: image.mediaType, data: image.base64 },
      })),
    ],
  }));
}

/**
 * History for Anthropic. Images come BEFORE the text: Anthropic's own recommendation, the model then reads the image as
 * context for the question.
 */
export function toAnthropicMessages(messages: readonly LlmMessage[]): Anthropic.MessageParam[] {
  return messages.map((m): Anthropic.MessageParam => {
    if (m.role === "user" && m.images?.length) {
      return {
        role: "user",
        content: [
          ...m.images.map(
            (image): Anthropic.ImageBlockParam => ({
              type: "image",
              source: {
                type: "base64",
                media_type: image.mediaType as Anthropic.Base64ImageSource["media_type"],
                data: image.base64,
              },
            })
          ),
          { type: "text", text: m.content },
        ],
      };
    }
    return { role: m.role, content: m.content };
  });
}

/** OpenAI-compatible content block, shared by Z.ai and the custom slot. */
type OpenAiContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export function openAiParts(text: string, images: AnalysisImage[]): OpenAiContentPart[] | string {
  // Without images the plain string form: some OpenAI-compatible endpoints (the custom slot can be anything) only tolerate the
  // array form with real vision models.
  if (images.length === 0) return text;
  return [
    { type: "text", text },
    ...images.map((image) => ({
      type: "image_url" as const,
      image_url: { url: `data:${image.mediaType};base64,${image.base64}` },
    })),
  ];
}
