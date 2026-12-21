import "server-only";

import { mapSavedPromptRows, type SavedPrompt } from "@/shared/lib/saved-prompts";

// The saved prompts for the terminal (app/api/cli/prompts). The terminal program's MCP server lists and reads them so
// another AI can fetch a saved prompt. This is the pure part: validate inputs, build the search pattern, shape rows into
// the response form. Auth and query live in the routes.

/** Default and bounds for `limit`. A number outside is clamped to the range, a non-number is an error. */
export const PROMPT_LIST_LIMIT = { default: 20, min: 1, max: 50 } as const;

/** Maximum search length in characters. Longer is an error, not silently cut: the caller should notice. */
export const PROMPT_QUERY_MAX = 200;

/** Length of the preview in characters (code points, no half emoji at the end). */
export const PROMPT_PREVIEW_CHARS = 200;

/** Only what the response needs is read. */
export const SAVED_PROMPT_COLUMNS = "id, created_at, outputs";

/** `null` means invalid (400). If the value is missing, the default applies. */
export function parseListLimit(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return PROMPT_LIST_LIMIT.default;
  if (!/^-?\d{1,6}$/.test(raw.trim())) return null;
  return Math.min(PROMPT_LIST_LIMIT.max, Math.max(PROMPT_LIST_LIMIT.min, Number(raw.trim())));
}

/** `undefined` means no search; `null`: too long (400). Whitespace at the edge does not count. */
export function parseQuery(raw: string | null): string | undefined | null {
  if (raw === null) return undefined;
  const q = raw.trim();
  if (q.length === 0) return undefined;
  return q.length > PROMPT_QUERY_MAX ? null : q;
}

/**
 * The pattern for `ilike` on a single column. The search text never goes into an `.or(...)` expression, where comma,
 * parenthesis and dot are syntax. In a simple filter everything after `ilike.` is the value; what remains to defuse are
 * LIKE's wildcards: `\`, `%` and `_` get a backslash. PostgREST turns every `*` into `%`, so an escaped star would then be
 * `\%` and match a real percent sign; the star therefore becomes `_` (any one character). That matches more than meant, and
 * `containsQuery` sieves it out.
 */
export function likePattern(q: string): string {
  const escaped = q.replace(/[\\%_]/g, (c) => `\\${c}`).replaceAll("*", "_");
  return `%${escaped}%`;
}

/** Whether the database may have returned more than was searched for because of a star. */
export function needsSieve(q: string): boolean {
  return q.includes("*");
}

/** The exact check without case, for the rows `likePattern` matched too generously. */
export function containsQuery(prompt: SavedPrompt, q: string): boolean {
  const needle = q.toLowerCase();
  return prompt.title.toLowerCase().includes(needle) || prompt.content.toLowerCase().includes(needle);
}

function preview(content: string): string {
  return Array.from(content).slice(0, PROMPT_PREVIEW_CHARS).join("");
}

type Row = { id: string; created_at: string; outputs: unknown };

/**
 * Merges the hits from title and prompt text: every row once, newest first, at most `limit`. Rows without a readable prompt
 * drop out (mapSavedPromptRows), so the list can be shorter than `limit`.
 */
export function toListItems(rows: Row[], limit: number, q?: string) {
  const unique = [...new Map(rows.map((row) => [row.id, row])).values()].sort((a, b) =>
    b.created_at.localeCompare(a.created_at)
  );
  return mapSavedPromptRows(unique)
    .filter((p) => !q || !needsSieve(q) || containsQuery(p, q))
    .slice(0, limit)
    .map((p) => ({ id: p.id, title: p.title, createdAt: p.createdAt, preview: preview(p.content) }));
}

/** A row as a whole prompt, or `null` if it carries no readable prompt. */
export function toDetail(row: Row): SavedPrompt | null {
  return mapSavedPromptRows([row])[0] ?? null;
}
