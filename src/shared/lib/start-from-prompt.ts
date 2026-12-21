import { MAX_USER_MESSAGE_CHARS } from "@/shared/lib/chat-limits";
import { isUuid } from "@/shared/lib/uuid";

// "Use as starting point": a new chat whose input field carries a saved prompt, above it a line for the change ("Adapt this
// prompt: "). The address holds only the ID (`?from=<id>`), never the text; the page loads it on the server
// (server/start-from-prompt.ts). It is sent only when the person wants.

/** Only what looks like a saved prompt's ID goes to the database at all. */
export function isSavedPromptId(value: unknown): value is string {
  return typeof value === "string" && isUuid(value);
}

/**
 * The start text for the input field: the line for the change, a blank line, the prompt. null if it doesn't fit in a message
 * (MAX_USER_MESSAGE_CHARS): then the card doesn't offer the way and the page prefills nothing, instead of setting a text the server would reject.
 */
export function startFromText(prefix: string, prompt: string): string | null {
  const body = prompt.trim();
  if (!body) return null;
  const text = `${prefix.trim()} \n\n${body}`;
  return text.length <= MAX_USER_MESSAGE_CHARS ? text : null;
}

/** Where the cursor stands in the start text: at the end of the first line, so the person writes right away what changes. */
export function startFromCaret(text: string): number {
  const end = text.indexOf("\n");
  return end === -1 ? text.length : end;
}

/** The new chat in the same project, otherwise a global one. */
export function startFromHref(promptId: string, projectId?: string | null): string {
  const query = `?from=${encodeURIComponent(promptId)}`;
  return projectId ? `/projects/${encodeURIComponent(projectId)}/chats/new${query}` : `/chats/new${query}`;
}
