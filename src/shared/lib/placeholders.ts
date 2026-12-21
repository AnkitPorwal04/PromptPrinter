// The square-bracket placeholders of a finished prompt ("[your name]", "[landlord's address]"): Finn sets them where he must or may
// not know something (system prompt). Here they are recognised and filled in, purely in the browser (#224). The detection is
// deliberately narrow: better one placeholder too few than a link, a source number or a list as an input field.

export type Placeholder = {
  /** Key for equal placeholders: lower case, whitespace collapsed. */
  key: string;
  /** How it stands in the prompt, without the brackets. */
  label: string;
};

/** What the person entered in the form, and which keys they marked as "no placeholder". */
export type PlaceholderFill = { values: Record<string, string>; skipped: ReadonlySet<string> };

// Not preceded by a word character, a closing bracket or a "/", "<" or ".": `list[index]`, `[text][ref]`, route segments like
// `/[id]/` in a path and types like `Array<[string, number]>` are no placeholders. Not followed by "(" or "[" (markdown link,
// image) or ": http" (reference).
const BRACKET = /(?<![\w)\]\\/<.])\[([^[\]\n]{2,80})\](?!\(|\[|:\s*https?:)/gu;

function isPlaceholderText(inner: string): boolean {
  const text = inner.trim();
  if (text.length < 2) return false;
  if (!/\p{L}/u.test(text)) return false; // [1], [2, 3], [...]
  if (/^["'{[<#^]/.test(text)) return false; // ["a", "b"], [{...}], [<tag>]
  if (/[=;(){}]/.test(text)) return false; // Code: [i = 0], [f(x)]
  if (text.startsWith("..")) return false; // [...slug]
  return true;
}

const keyOf = (label: string) => label.replace(/\s+/g, " ").trim().toLowerCase();

type Hit = { index: number; length: number; label: string };

function scan(prompt: string): Hit[] {
  const hits: Hit[] = [];
  for (const m of prompt.matchAll(BRACKET)) {
    if (isPlaceholderText(m[1])) {
      hits.push({ index: m.index ?? 0, length: m[0].length, label: m[1].replace(/\s+/g, " ").trim() });
    }
  }
  return hits;
}

/** The prompt's placeholders, each only once, in the order of first appearance. */
export function findPlaceholders(prompt: string): Placeholder[] {
  const seen = new Map<string, Placeholder>();
  for (const hit of scan(prompt)) {
    const key = keyOf(hit.label);
    if (!seen.has(key)) seen.set(key, { key, label: hit.label });
  }
  return [...seen.values()];
}

/** Replaces every placeholder including brackets with what `replace` returns; on null it stays. */
export function mapPlaceholders(prompt: string, replace: (placeholder: Placeholder) => string | null): string {
  let out = "";
  let cursor = 0;
  for (const hit of scan(prompt)) {
    const next = replace({ key: keyOf(hit.label), label: hit.label });
    if (next === null) continue;
    out += prompt.slice(cursor, hit.index) + next;
    cursor = hit.index + hit.length;
  }
  return out + prompt.slice(cursor);
}

/** The trimmed input for a key, or null (empty, only whitespace, or marked as "no placeholder"). */
export function filledValue(key: string, values: Record<string, string>, skip: ReadonlySet<string>): string | null {
  // Own keys only: a placeholder "[constructor]" would otherwise find Object.prototype.constructor.
  const value = Object.hasOwn(values, key) ? values[key]?.trim() : undefined;
  return value && !skip.has(key) ? value : null;
}

/**
 * Fills in the inputs. A placeholder without input (empty or only whitespace) stays, and keys in `skip` are marked by the person as
 * "no placeholder" and stay as well.
 */
export function fillPlaceholders(
  prompt: string,
  values: Record<string, string>,
  skip: ReadonlySet<string> = new Set()
): string {
  return mapPlaceholders(prompt, (p) => filledValue(p.key, values, skip));
}

/**
 * Did `filled` arise from `original` by replacing only placeholders? Each placeholder stands for any text (also itself),
 * everything between must stay the same. That is a pattern with stars between fixed pieces, and for it the first occurrence of
 * each middle piece is always a right choice: no backtracking, at most length times length. Equal placeholders may be filled
 * differently, that does no harm.
 */
export function isFilledFrom(original: string, filled: string): boolean {
  const hits = scan(original);
  if (hits.length === 0) return filled === original;
  const pieces: string[] = [];
  let cursor = 0;
  for (const hit of hits) {
    pieces.push(original.slice(cursor, hit.index));
    cursor = hit.index + hit.length;
  }
  pieces.push(original.slice(cursor));

  const first = pieces[0];
  const last = pieces[pieces.length - 1];
  if (!filled.startsWith(first) || filled.length < first.length + last.length || !filled.endsWith(last)) return false;
  const end = filled.length - last.length;
  let at = first.length;
  for (const piece of pieces.slice(1, -1)) {
    const found = filled.indexOf(piece, at);
    if (found < 0 || found + piece.length > end) return false;
    at = found + piece.length;
  }
  return true;
}
