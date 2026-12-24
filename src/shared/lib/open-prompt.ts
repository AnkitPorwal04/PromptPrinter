// A link to one saved prompt: `/prompts?open=<id>` unfolds its card and scrolls to it. The palette (shell) builds the address, the
// page and its list (features/prompts) read it. It carries only the id, never title or text.

export const SAVED_PROMPTS_PATH = "/prompts";
export const OPEN_PROMPT_PARAM = "open";

export function openPromptHref(promptId: string): string {
  return `${SAVED_PROMPTS_PATH}?${OPEN_PROMPT_PARAM}=${encodeURIComponent(promptId)}`;
}
