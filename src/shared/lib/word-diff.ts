/**
 * Word diff of two versions of a prompt, for the history of saved prompts. Without a package: every dependency goes through
 * `audit:gate`, and the algorithm is short.
 *
 * Myers diff (O((N+M)·D)) over words and whitespace, so both versions arise again from the parts: `same` + `removed` gives the old
 * text, `same` + `added` the new. A common start and a common end don't count. Only the rows of the steps that are needed are
 * stored (D² numbers). If there are more than `maxEdits` steps, it compares lines instead of words, and if that isn't enough
 * either, the old version stands entirely as removed and the new one entirely as added. That keeps the comparison fast in the
 * browser even at 40 000 characters.
 */

export type DiffKind = "same" | "added" | "removed";
export type DiffPart = { kind: DiffKind; text: string };

/** Maximum number of edit steps before switching to lines and then to "all new". */
export const MAX_DIFF_EDITS = 2000;

const WORDS = /\s+|[^\s]+/g;
const LINES = /[^\n]*\n|[^\n]+/g;

export function diffWords(before: string, after: string, maxEdits = MAX_DIFF_EDITS): DiffPart[] {
  if (before === after) return before ? [{ kind: "same", text: before }] : [];
  return (
    diffTokens(before.match(WORDS) ?? [], after.match(WORDS) ?? [], maxEdits) ??
    diffTokens(before.match(LINES) ?? [], after.match(LINES) ?? [], maxEdits) ??
    wholesale(before, after)
  );
}

/** Does at least one character change? For "no change" in the comparison. */
export function hasChanges(parts: readonly DiffPart[]): boolean {
  return parts.some((p) => p.kind !== "same");
}

function wholesale(before: string, after: string): DiffPart[] {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end += 1;
  }
  return merge([
    { kind: "same", text: before.slice(0, start) },
    { kind: "removed", text: before.slice(start, before.length - end) },
    { kind: "added", text: after.slice(start, after.length - end) },
    { kind: "same", text: before.slice(before.length - end) },
  ]);
}

/** Diff of two sequences; null if it would need more than `maxEdits` steps. */
function diffTokens(a: string[], b: string[], maxEdits: number): DiffPart[] | null {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) {
    tail += 1;
  }
  const middle = myers(a.slice(head, a.length - tail), b.slice(head, b.length - tail), maxEdits);
  if (!middle) return null;
  return merge([
    { kind: "same", text: a.slice(0, head).join("") },
    ...middle,
    { kind: "same", text: a.slice(a.length - tail).join("") },
  ]);
}

function myers(a: string[], b: string[], maxEdits: number): DiffPart[] | null {
  const n = a.length;
  const m = b.length;
  // trace[d][k + d] = the furthest x on diagonal k after d steps.
  const trace: Int32Array[] = [];
  const reach = (d: number, k: number) => trace[d][k + d];

  for (let d = 0; d <= Math.min(n + m, maxEdits); d += 1) {
    const v = new Int32Array(2 * d + 1);
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (d === 0) x = 0;
      else if (k === -d || (k !== d && reach(d - 1, k - 1) < reach(d - 1, k + 1))) x = reach(d - 1, k + 1);
      else x = reach(d - 1, k - 1) + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x += 1;
        y += 1;
      }
      v[k + d] = x;
      if (x >= n && y >= m) {
        trace.push(v);
        return backtrack(trace, a, b);
      }
    }
    trace.push(v);
  }
  return null;
}

function backtrack(trace: Int32Array[], a: string[], b: string[]): DiffPart[] {
  const reach = (d: number, k: number) => trace[d][k + d];
  const out: DiffPart[] = [];
  let x = a.length;
  let y = b.length;

  for (let d = trace.length - 1; d > 0; d -= 1) {
    const k = x - y;
    const down = k === -d || (k !== d && reach(d - 1, k - 1) < reach(d - 1, k + 1));
    const prevK = down ? k + 1 : k - 1;
    const prevX = reach(d - 1, prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      out.push({ kind: "same", text: a[x - 1] });
      x -= 1;
      y -= 1;
    }
    if (down) {
      out.push({ kind: "added", text: b[y - 1] });
      y -= 1;
    } else {
      out.push({ kind: "removed", text: a[x - 1] });
      x -= 1;
    }
  }
  while (x > 0 && y > 0) {
    out.push({ kind: "same", text: a[x - 1] });
    x -= 1;
    y -= 1;
  }
  return out.reverse();
}

/**
 * Merges: equal places in one piece, and every block between two equal places as one removed and one added part, in this order.
 * Empty parts drop out.
 */
function merge(parts: DiffPart[]): DiffPart[] {
  const out: DiffPart[] = [];
  let removed = "";
  let added = "";
  const flush = () => {
    if (removed) out.push({ kind: "removed", text: removed });
    if (added) out.push({ kind: "added", text: added });
    removed = "";
    added = "";
  };
  for (const part of parts) {
    if (!part.text) continue;
    if (part.kind === "removed") removed += part.text;
    else if (part.kind === "added") added += part.text;
    else {
      flush();
      const last = out[out.length - 1];
      if (last?.kind === "same") last.text += part.text;
      else out.push({ kind: "same", text: part.text });
    }
  }
  flush();
  return out;
}
