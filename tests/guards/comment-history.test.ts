import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Comments are English, say what holds and why, and carry no history; the history stands in the changelog (CLAUDE.md). Two
// checks. (1) German in a comment is never allowed: a quoted German string is stripped first, everything else fails. (2) History
// and narration are cleaned when touched, so a ratchet instead of a ban: per file the number of findings may not exceed the
// baseline in comment-history.baseline.json, a file without an entry starts at 0. Whoever cleans lowers the baseline with
// `COMMENT_BASELINE_WRITE=1 npx vitest run tests/guards/comment-history.test.ts`.

const ROOT = process.cwd();
const BASELINE_PATH = join(ROOT, "tests/guards/comment-history.baseline.json");

const ROOT_FILES = /^(next|vitest|playwright)(\.prod)?\.config\.ts$|^eslint\.config\.mjs$|^Dockerfile$|^docker-compose[\w.-]*\.yml$|^vitest\.setup\.ts$/;
const COMMENT_LINE = /^\s*(\/\/|\/\*|\*|\{\/\*)/;
const HASH_COMMENT_LINE = /^\s*#(?!!)/;
const SQL_COMMENT_LINE = /^\s*--/;
const TRAILING_COMMENT = /\s\/\/\s(.*)$/;

// Dates, audit identifiers ("K-2", "F-4/U-6"), references to reports and troubleshooting as narrative.
const HISTORY_MARKER = /\b20\d\d-\d\d-\d\d\b|\b\d{1,2}\.\d{1,2}\.20\d\d\b|\b[A-Z]{1,2}-\d{1,3}\b|\bAudit\b|\bfound the hard way\b/g;
// Narrative without a date. "used to" not after a form of "be" ("is used to sign" describes today). False alarms remain possible
// ("the page no longer exists"): then write the sentence so that it manages without the word.
const NARRATION_MARKER = /(?<!\b(?:is|are|be|being)\s)\b[Uu]sed to\b|\b[Nn]o longer\b|\b[Ff]ormerly\b|\b[Bb]ack then\b/g;

// German in a comment: umlauts, eszett, or a word that is German and not English. Words that are valid in both languages
// (the article "die", "an", "so", "in", "man", "was", "war") stay out of the list.
const GERMAN_WORD =
  /[äöüÄÖÜß]|\b(?:der|das|den|dem|und|oder|nicht|wird|werden|ist|sind|für|mit|ein|eine|einen|einer|kein|keine|wenn|bei|auf|aus|nur|auch|dass|nach|von|zum|zur|sich|dann|aber|noch|statt|damit|weil|jede[rsmn]?|dieser|diese[sn]?|hier|darf|muss|kann|gibt|ohne|über|unter|zwischen|gegen|durch|bleibt|steht|liegt|gilt|Seite|Datei|Nutzer|Konto|Zeile|Fehler|sonst|jetzt|wegen|beim|vom|gewollt|lässt|gehört|braucht|zählt|heisst|müssen|sollen|haben|hält|läuft|kommt|wurde|worden|zwei|drei|erst|danach|davor|dazu|dafür|deshalb|daher|sondern|sowie|ausser|eigene[rsmn]?|Wert|Werte|Dateien|Zeilen|Antwort|Anfrage|fuer|ueber|koennen|muessen|waere|wuerde|zurueck|pruefen|gehoert|spaeter|laeuft|moeglich)\b/;
// Quoted text is an example or a literal ("Bestätigen Sie …"), not the comment's own language.
const QUOTED = /"[^"]*"|`[^`]*`|'[^']*'|„[^“]*“/g;

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules" || entry.name === ".next") return [];
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const CODE = /\.(tsx?|mjs|cjs)$/;

function checkedFiles(): string[] {
  const dirs = ["src", "tests", "e2e", "cli", "skill", "scripts", ".github", "supabase"];
  const all = dirs.flatMap((d) => {
    try {
      return walk(join(ROOT, d));
    } catch {
      return [];
    }
  });
  const kept = all.filter((f) => CODE.test(f) || /\.(ya?ml|sql|toml)$/.test(f)).filter((f) => !/[\\/]fixtures?[\\/]/.test(f));
  const root = readdirSync(ROOT)
    .filter((name) => ROOT_FILES.test(name) || name === ".env.example")
    .map((name) => join(ROOT, name));
  return [...kept, ...root].map((f) => relative(ROOT, f).replace(/\\/g, "/"));
}

// The comment text of a line, or undefined for code. A `//` inside a string literal is no comment: an odd number of quotes in front.
function commentOf(file: string, line: string): string | undefined {
  if (/\.(ya?ml|toml)$|(^|\/)(Dockerfile|\.env\.example)$/.test(file)) return HASH_COMMENT_LINE.test(line) ? line : undefined;
  if (file.endsWith(".sql")) return SQL_COMMENT_LINE.test(line) ? line : undefined;
  if (COMMENT_LINE.test(line)) return line;
  const match = TRAILING_COMMENT.exec(line);
  if (!match) return undefined;
  const before = line.slice(0, match.index);
  for (const quote of ['"', "'", "`"]) if ((before.split(quote).length - 1) % 2 === 1) return undefined;
  return match[1];
}

function countFindings(file: string, text: string): number {
  let count = 0;
  for (const line of text.split(/\r?\n/)) {
    const comment = commentOf(file, line);
    if (comment) for (const marker of [HISTORY_MARKER, NARRATION_MARKER]) count += (comment.match(marker) ?? []).length;
  }
  return count;
}

function germanLines(file: string, text: string): string[] {
  const out: string[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const comment = commentOf(file, line);
    if (comment && GERMAN_WORD.test(comment.replace(QUOTED, ""))) out.push(`${file}:${index + 1}: ${line.trim().slice(0, 100)}`);
  });
  return out;
}

function measure(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const file of checkedFiles().sort()) {
    const count = countFindings(file, readFileSync(join(ROOT, file), "utf8"));
    if (count > 0) out[file] = count;
  }
  return out;
}

describe("Comments: English, no history", () => {
  it("recognises the history patterns and leaves code alone", () => {
    expect(countFindings("a.ts", "// Audit K-2 of 2026-10-04")).toBe(3);
    expect(countFindings("a.ts", 'const d = "2026-10-04";')).toBe(0);
    expect(countFindings("a.ts", "const x = 1; // state of 04.10.2026")).toBe(1);
    expect(countFindings("Dockerfile", "# found the hard way\nRUN echo 2026-10-04")).toBe(1);
    expect(countFindings("a.sql", "-- run after 2026-10-04")).toBe(1);
  });

  it("recognises narration without a date and leaves the present alone", () => {
    expect(countFindings("a.ts", "// This used to be a wall. It is no longer one.")).toBe(2);
    expect(countFindings("a.ts", "// Used to be a wall.\n// No longer one.")).toBe(2);
    expect(countFindings("a.ts", "// Formerly a list, back then without a limit.")).toBe(2);
    expect(countFindings("a.ts", "// The key is used to sign, both are used to check, it can be used to log in.")).toBe(0);
    expect(countFindings("a.ts", "// unused tools")).toBe(0);
    expect(countFindings("a.ts", 'const text = "no longer";')).toBe(0);
  });

  it("recognises German in comments and leaves quoted literals and code alone", () => {
    expect(germanLines("a.ts", "// Das gilt für alle")).toHaveLength(1);
    expect(germanLines("a.ts", "// gilt fuer alle")).toHaveLength(1);
    expect(germanLines("a.ts", "const x = 1; // wird nicht gelesen")).toHaveLength(1);
    expect(germanLines("a.ts", "/** Name der Datei. */")).toHaveLength(1);
    expect(germanLines("Dockerfile", "# Nur für Entwicklung")).toHaveLength(1);
    expect(germanLines("a.sql", "-- Zeile über der Tabelle")).toHaveLength(1);
    expect(germanLines("a.ts", '// The error reads "Bestätigen Sie das".')).toHaveLength(0);
    expect(germanLines("a.ts", "// This explains the die-roll and the lock.")).toHaveLength(0);
    expect(germanLines("a.ts", 'const text = "Das ist ein Satz"; const url = "a // und b";')).toHaveLength(0);
    expect(germanLines("a.ts", "const label = \"Zeile\"; // Label for the row")).toHaveLength(0);
  });

  it("reads the configuration, build and SQL files too", () => {
    const checked = checkedFiles();
    for (const name of [
      "next.config.ts",
      "Dockerfile",
      "docker-compose.yml",
      ".github/workflows/ci.yml",
      ".github/dependabot.yml",
      ".env.example",
      "supabase/config.toml",
      "supabase/migrations/0065_explicit_table_privileges.sql",
    ]) {
      expect(checked, name).toContain(name);
    }
    expect(checked.some((f) => f.startsWith("tests/guards/"))).toBe(true);
    expect(checked.some((f) => f.startsWith("cli/src/"))).toBe(true);
  });

  it("has no German comment anywhere", () => {
    const found = checkedFiles()
      .sort()
      .flatMap((file) => germanLines(file, readFileSync(join(ROOT, file), "utf8")));
    expect(found, `Comments are English (CLAUDE.md). German found:\n${found.join("\n")}`).toEqual([]);
  });

  it("does not grow beyond the baseline in any file", () => {
    const current = measure();
    if (process.env.COMMENT_BASELINE_WRITE === "1") {
      writeFileSync(BASELINE_PATH, `${JSON.stringify(current, null, 2)}\n`);
    }
    const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as Record<string, number>;
    const over = Object.entries(current)
      .filter(([file, count]) => count > (baseline[file] ?? 0))
      .map(([file, count]) => `${file}: ${count} (baseline ${baseline[file] ?? 0})`);
    expect(
      over,
      `New history comments. Comments say what holds and why; the history belongs in the changelog:\n${over.join("\n")}`
    ).toEqual([]);
  });

  it("is never above the measured state: whoever cleans lowers the baseline too", () => {
    const current = measure();
    const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as Record<string, number>;
    const stale = Object.entries(baseline)
      .filter(([file, count]) => count > (current[file] ?? 0))
      .map(([file, count]) => `${file}: baseline ${count}, measured ${current[file] ?? 0}`);
    expect(
      stale,
      `Rewrite the baseline: COMMENT_BASELINE_WRITE=1 npx vitest run tests/guards/comment-history.test.ts\n${stale.join("\n")}`
    ).toEqual([]);
  });
});
