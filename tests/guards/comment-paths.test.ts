import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// #139: comments referred to files that don't exist (`lib/llm.ts` lies in `src/server/llm/`, `src/lib/` doesn't exist). A
// reference to a missing file sends readers and AI sessions in the wrong direction, and it goes stale silently as soon as someone
// moves a file.
// Checked are paths in comment lines under `src/` and in the configuration and operations files (CHECKED_ROOT, CHECKED_DIRS; #218):
// a path with at least one slash and an extension like .ts, .tsx, .mjs, .sql, .md, .json or .yml. It counts as present if any file
// in the repository (src, tests, e2e, scripts, docs, supabase, .github, cli, skill) has that name or ends in it: `lib/plans.ts`
// matches `src/shared/lib/plans.ts`, `server/consent.ts` matches `src/server/consent.ts`. What is meant is the way "path relative
// to `src/`" from CLAUDE.md.
// A file name without a directory (.ts, .tsx, .mjs) in the configuration and operations files counts as present if any file has
// that name; under `src/` it stays unchecked (there many short names stand like `llm.ts` for a module).

const ROOT = process.cwd();
const SCANNED = ["src", "tests", "e2e", "scripts", "docs", "supabase", ".github", "cli", "skill"];

// Files in the root directory and directories outside `src/` whose comments are checked too.
const CHECKED_ROOT = /^[\w-]+(?:\.[\w-]+)*\.config\.(?:ts|mjs)$|^Dockerfile$|^docker-compose[\w.-]*\.yml$/;
const CHECKED_DIRS = ["scripts/", ".github/", "e2e/"];

// Examples that deliberately are no files of the repo (a monorepo path as an example, test data).
const ILLUSTRATIVE = new Set(["apps/web/package.json", "src/a.ts"]);

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.name === "node_modules" || entry.name === ".next" || entry.name === ".git") return [];
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const files = SCANNED.flatMap((dir) => {
  try {
    return statSync(join(ROOT, dir)).isDirectory() ? walk(join(ROOT, dir)) : [];
  } catch {
    return [];
  }
}).map((file) => relative(ROOT, file).replace(/\\/g, "/"));

const rootFiles = readdirSync(ROOT, { withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => entry.name);

const everything = [...files, ...rootFiles];
const known = new Set(everything);
const exists = (token: string) => known.has(token) || files.some((file) => file.endsWith(`/${token}`));
const basenames = new Set(everything.map((file) => file.slice(file.lastIndexOf("/") + 1)));

// `(?<![\w@/.(-])` keeps parts of URLs and package names (`@scope/pkg`) out, the character class allows route groups like `(app)`
// and dynamic segments like `[id]` in the path.
const TOKEN = /(?<![\w@/.-])((?:[\w.[\]()-]+\/)+[\w.[\]-]+\.(?:tsx?|mjs|sql|md|json|ya?ml))(?![\w/])/g;
// A file name without a directory, only with code extensions: `.json` and `.md` often name tool files in running text.
const BARE = /(?<![\w@/.-])([\w-]+\.(?:tsx?|mjs))(?![\w/.-])/g;
const COMMENT_LINE = /^\s*(\/\/|\/\*|\*|\{\/\*)/;
// YAML and Dockerfile comment with `#`, the shebang line is no comment.
const HASH_COMMENT_LINE = /^\s*#(?!!)/;

function checkedFiles(): string[] {
  const source = (f: string) => f.startsWith("src/") && /\.(tsx?|mjs)$/.test(f);
  const config = (f: string) => CHECKED_DIRS.some((dir) => f.startsWith(dir)) && /\.(tsx?|mjs|ya?ml)$/.test(f);
  const root = (f: string) => !f.includes("/") && CHECKED_ROOT.test(f);
  return everything.filter((f) => source(f) || config(f) || root(f));
}

function stale(): string[] {
  const out: string[] = [];
  for (const file of checkedFiles()) {
    const commentLine = /\.ya?ml$|^Dockerfile$/.test(file) ? HASH_COMMENT_LINE : COMMENT_LINE;
    readFileSync(join(ROOT, file), "utf8")
      .split(/\r?\n/)
      .forEach((line, index) => {
        if (!commentLine.test(line)) return;
        for (const match of file.startsWith("src/") ? [] : line.matchAll(BARE)) {
          if (!basenames.has(match[1]) && !ILLUSTRATIVE.has(match[1])) out.push(`${file}:${index + 1}: ${match[1]}`);
        }
        for (const match of line.matchAll(TOKEN)) {
          let token = match[1];
          // A parenthesis in front belongs to the sentence ("(server/consent.ts)"), not to a route group.
          const first = token.split("/")[0];
          if (first.startsWith("(") && !first.includes(")")) token = token.slice(1);
          // Relative references like "../(workspace)/layout.tsx" count from the first directory name.
          token = token.replace(/^(\.\.?\/)+/, "");
          if (ILLUSTRATIVE.has(token) || exists(token)) continue;
          out.push(`${file}:${index + 1}: ${token}`);
        }
      });
  }
  return out;
}

describe("Pfade in Kommentaren", () => {
  it("findet den Quellbaum", () => {
    expect(files.filter((f) => f.startsWith("src/")).length).toBeGreaterThan(300);
  });

  it("liest die Konfigurations- und Betriebsdateien mit", () => {
    const checked = checkedFiles();
    for (const name of [
      "next.config.ts",
      "playwright.prod.config.ts",
      "postcss.config.mjs",
      "Dockerfile",
      "docker-compose.yml",
      "scripts/check-env.mjs",
      ".github/workflows/ci.yml",
      "e2e/chat.spec.ts",
    ]) {
      expect(checked, name).toContain(name);
    }
  });

  it("verweisen auf Dateien, die es gibt", () => {
    const missing = stale();
    expect(
      missing,
      `Diese Kommentare nennen Dateien, die es nicht (mehr) gibt. Pfad nachziehen, relativ zu src/ (CLAUDE.md):\n${missing.join("\n")}`
    ).toEqual([]);
  });
});
