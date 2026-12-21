import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// File sizes.
// Without a limit that something fails on, every file grows back. Agreed: code files at most 400 lines, CLAUDE.md at most 450
// (a guide, no diary).
// The files that lie above it today stand with an upper limit in the list below: they may not grow further, and as soon as one
// falls below 400, the test demands deleting its entry. The way down is the way to get the list empty. Dictionaries are data, not
// logic, and have a limit of their own, more generous.

const ROOT = process.cwd();
const MAX_CODE_LINES = 400;
const MAX_CLAUDE_MD_LINES = 450;

/** Over 400 lines today, with an upper limit (a little above the current state). Delete the entry as soon as the file gets smaller. */
const OVER_LIMIT: Record<string, number> = {
  "src/features/marketing/components/hero.tsx": 610,
};

/** Generated (`supabase gen types`): grows with the schema and can't be split. */
const GENERATED = new Set(["src/shared/supabase/database.types.ts"]);

/** Dictionaries: data, not logic. */
const DICTIONARY_DIR = "src/shared/i18n/messages/";
// The limit grew with the consent texts (voice mode, Z.ai), the prompt check, placeholders, the quality line, refining and
// suggestions, "About me", sharing saved prompts, the free prompts, "Open in ChatGPT/Claude" and the trial run, each in five languages.
const MAX_DICTIONARY_LINES = 1100;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const lines = (path: string) => {
  // Like `wc -l`: after the last line break no further line begins.
  const text = readFileSync(path, "utf8");
  return text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
};
const rel = (path: string) => relative(ROOT, path).replaceAll("\\", "/");

describe("Dateigrößen", () => {
  const files = sourceFiles(join(ROOT, "src")).map((p) => ({ path: rel(p), lines: lines(p) }));

  it("jede Code-Datei hat höchstens 400 Zeilen, oder steht mit einer Obergrenze in der Liste", () => {
    const tooBig = files
      .filter((f) => !f.path.startsWith(DICTIONARY_DIR) && !GENERATED.has(f.path))
      .filter((f) => f.lines > (OVER_LIMIT[f.path] ?? MAX_CODE_LINES))
      .map((f) => `${f.path}: ${f.lines} Zeilen (erlaubt: ${OVER_LIMIT[f.path] ?? MAX_CODE_LINES})`);
    expect(
      tooBig,
      `Zu große Dateien. Zerlegen (siehe CLAUDE.md, "Struktur") statt die Grenze anzuheben:\n  ${tooBig.join("\n  ")}`
    ).toEqual([]);
  });

  it("jeder Eintrag der Liste ist noch nötig (die Datei liegt über 400 Zeilen)", () => {
    const sizes = new Map(files.map((f) => [f.path, f.lines]));
    const stale = Object.keys(OVER_LIMIT).filter((path) => (sizes.get(path) ?? 0) <= MAX_CODE_LINES);
    expect(
      stale,
      `Diese Dateien sind klein genug (oder verschwunden): Eintrag in tests/guards/file-size.test.ts löschen:\n  ${stale.join("\n  ")}`
    ).toEqual([]);
  });

  it("die Wörterbücher bleiben unter ihrer Grenze (sie wachsen mit den Texten, nicht mit der Logik)", () => {
    const big = files
      .filter((f) => f.path.startsWith(DICTIONARY_DIR) && f.lines > MAX_DICTIONARY_LINES)
      .map((f) => `${f.path}: ${f.lines}`);
    expect(big).toEqual([]);
  });

  it("CLAUDE.md bleibt eine Anleitung: höchstens 450 Zeilen", () => {
    expect(lines(join(ROOT, "CLAUDE.md"))).toBeLessThanOrEqual(MAX_CLAUDE_MD_LINES);
  });
});
