/**
 * The pattern for `ilike` on a single column. The search text never goes into an `.or(...)` expression, where comma,
 * parenthesis and dot are syntax. In a simple filter everything after `ilike.` is the value; what remains to defuse are
 * LIKE's wildcards: `\`, `%` and `_` get a backslash. PostgREST turns every `*` into `%`, so an escaped star would then be
 * `\%` and match a real percent sign; the star therefore becomes `_` (any one character). That matches more than meant, and
 * the caller sieves it out.
 */
export function likePattern(q: string): string {
  const escaped = q.replace(/[\\%_]/g, (c) => `\\${c}`).replaceAll("*", "_");
  return `%${escaped}%`;
}

/** Whether the database may have returned more than was searched for because of a star. */
export function needsSieve(q: string): boolean {
  return q.includes("*");
}
