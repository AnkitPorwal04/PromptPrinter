// Like `extractPrompt` in the main repo (shared/lib/saved-prompts.ts), so /copy and /save in the terminal yield the same
// text as "Save prompt" in the browser: the last block of type `text` is preferred, otherwise the longest. The closing
// fence may sit mid-line; glm-4.5-air often writes it that way.
const FENCE = /```([^\n`]*)\n([\s\S]*?)```/g;

export function extractPrompt(markdown) {
  const blocks = [];
  for (const match of markdown.matchAll(FENCE)) {
    const body = match[2].replace(/\n$/, "").trim();
    if (body) blocks.push({ lang: match[1].trim().toLowerCase(), body });
  }
  if (blocks.length === 0) return null;
  const text = blocks.filter((block) => block.lang === "text");
  if (text.length > 0) return text[text.length - 1].body;
  return blocks.reduce((longest, block) => (block.body.length > longest.body.length ? block : longest)).body;
}
