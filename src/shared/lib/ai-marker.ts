/**
 * Marking of AI-generated content as far as it leaves the app as a file or stream (EU AI Act Art. 50(2)).
 *
 * What this is and isn't: a **first, machine-readable layer**. The Commission's code of conduct (June 2026) asks for several layers
 * for text (metadata, watermarks, among others) and ways to verify the origin; there is no recognised method for plain text yet.
 * Only what can be set without changing the content stands here:
 *
 *   - the answer of /api/chat carries the header `x-ai-generated: true`,
 *   - a downloaded markdown file begins with an HTML comment (invisible in the view, readable in the raw text),
 *   - an exported PDF carries the properties subject and keyword and at the bottom of every page the visible notice.
 *
 * Not marked: the text in the chat itself and when copying. The first notice stands there (Art. 50(1), "Finn is an AI and can make
 * mistakes" under the input field); we write no marker into the prompt that is pasted into another AI, it would change the result.
 * Whether that suffices is open, see docs/SETUP.md, "AI labelling".
 */
export const AI_GENERATED_MARKER = "<!-- ai-generated: true; generator: PromptPrinter (Finn) -->";

export const AI_GENERATED_SUBJECT = "Made with AI (PromptPrinter)";
export const AI_GENERATED_KEYWORD = "ai-generated";
export const AI_GENERATED_FOOTER = "PromptPrinter · made with AI";

/** Puts the marker before a markdown document, once (a marked document stays as it is). */
export function markAiMarkdown(markdown: string): string {
  if (markdown.startsWith(AI_GENERATED_MARKER)) return markdown;
  return `${AI_GENERATED_MARKER}\n\n${markdown}`;
}
