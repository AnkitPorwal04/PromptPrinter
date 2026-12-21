/**
 * The test coverage per directory, from the file coverage-summary.json in the report folder (`npm run test:coverage`, reporter
 * `json-summary` in vitest.config.ts).
 * Vitest names a total and a number per file. The question that matters lies in between: how thin is the safety net in
 * `src/server/` and in `src/app/api/`, the places with secrets, money and rate limit? This script adds the files up per directory
 * (from hits and totals, not from averages of percentages) and writes a Markdown table, in CI additionally into the run's summary.
 * Below stand the files of which no test executes a statement: their number shows a regression that a per-directory quota swallows.
 * There is deliberately no threshold and no failure because of a number (#221): first a baseline (docs/SETUP.md, "Test coverage"),
 * after that a ratchet if the maintainer wants it. The exit code says only whether the report was readable.
 * Usage: node scripts/coverage-summary.mjs [path to coverage-summary.json]
 * Exit:  0 table written · 1 report missing or unreadable
 */

import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/**
 * The table's groups. A file belongs in the first that matches; "Rest" catches what none names, so the rows add up to the total.
 * @type {{ label: string, test: (path: string) => boolean }[]}
 */
export const GROUPS = [
  { label: "src/server/", test: (p) => p.startsWith("src/server/") },
  { label: "src/app/api/", test: (p) => p.startsWith("src/app/api/") },
  { label: "src/app/ (Seiten, ohne api)", test: (p) => p.startsWith("src/app/") },
  { label: "src/features/", test: (p) => p.startsWith("src/features/") },
  { label: "src/shared/", test: (p) => p.startsWith("src/shared/") },
  { label: "src/shell/", test: (p) => p.startsWith("src/shell/") },
  { label: "Rest", test: () => true },
];

const KINDS = /** @type {const} */ (["lines", "statements", "branches", "functions"]);

/** The path from `src/` on, with `/`, whether the report came from Windows or Linux. */
export function relativePath(path) {
  const unix = path.replaceAll("\\", "/");
  const at = unix.lastIndexOf("/src/");
  return at >= 0 ? unix.slice(at + 1) : unix;
}

/**
 * @param {Record<string, Record<string, { total: number, covered: number }>>} summary content of coverage-summary.json
 * @returns {{ label: string, files: number, lines: Cell, statements: Cell, branches: Cell, functions: Cell }[]}
 * @typedef {{ covered: number, total: number }} Cell
 */
export function summarize(summary, groups = GROUPS) {
  const rows = groups.map((group) => ({
    label: group.label,
    files: 0,
    ...Object.fromEntries(KINDS.map((kind) => [kind, { covered: 0, total: 0 }])),
  }));

  for (const [path, entry] of Object.entries(summary)) {
    if (path === "total") continue;
    const rel = relativePath(path);
    const index = groups.findIndex((group) => group.test(rel));
    if (index < 0) continue;
    rows[index].files += 1;
    for (const kind of KINDS) {
      rows[index][kind].covered += entry[kind]?.covered ?? 0;
      rows[index][kind].total += entry[kind]?.total ?? 0;
    }
  }

  const total = summary.total;
  const all = {
    label: "Gesamt",
    files: rows.reduce((sum, row) => sum + row.files, 0),
    ...Object.fromEntries(KINDS.map((kind) => [kind, { covered: total?.[kind]?.covered ?? 0, total: total?.[kind]?.total ?? 0 }])),
  };
  return [...rows.filter((row) => row.files > 0), all];
}

/** "83,4 %" or "-" for a figure without a denominator (a group with no branches at all). */
export function percent({ covered, total }) {
  if (total === 0) return "-";
  return `${((covered / total) * 100).toFixed(1).replace(".", ",")} %`;
}

export function toMarkdown(rows) {
  const lines = [
    "| Verzeichnis | Dateien | Zeilen | Anweisungen | Zweige | Funktionen |",
    "|---|---:|---:|---:|---:|---:|",
    ...rows.map(
      (row) =>
        `| ${row.label} | ${row.files} | ${percent(row.lines)} | ${percent(row.statements)} | ${percent(row.branches)} | ${percent(row.functions)} |`
    ),
  ];
  return lines.join("\n");
}

/**
 * The files with statements of which none was executed, as paths from `src/`, sorted. A file without statements (types only)
 * doesn't count: there is nothing to execute in it.
 * @param {Record<string, Record<string, { total: number, covered: number }>>} summary content of coverage-summary.json
 * @returns {string[]}
 */
export function untestedFiles(summary) {
  return Object.entries(summary)
    .filter(([path, entry]) => path !== "total" && (entry.statements?.total ?? 0) > 0 && entry.statements.covered === 0)
    .map(([path]) => relativePath(path))
    .sort();
}

/** The line with the number and below the list, without such a file only the line. */
export function untestedReport(files) {
  return { title: `Dateien bei 0 % der Anweisungen: ${files.length}`, list: files.map((file) => `- ${file}`).join("\n") };
}

function main() {
  const path = process.argv[2] ?? "coverage/coverage-summary.json";
  if (!existsSync(path)) {
    console.error(`coverage-summary: ${path} fehlt. Erst \`vitest run --coverage\` (npm run test:coverage).`);
    process.exit(1);
  }
  let summary;
  try {
    summary = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    console.error(`coverage-summary: ${path} ist kein lesbares JSON (${err instanceof Error ? err.message : err}).`);
    process.exit(1);
  }

  const table = toMarkdown(summarize(summary));
  const { title, list } = untestedReport(untestedFiles(summary));
  console.log(`\nTestabdeckung je Verzeichnis\n\n${table}\n\n${title}\n${list}`);

  // In CI the same lands in the run's summary, the list collapsed.
  const stepSummary = process.env.GITHUB_STEP_SUMMARY;
  if (!stepSummary) return;
  const files = list ? `<details><summary>${title}</summary>\n\n${list}\n\n</details>` : title;
  appendFileSync(stepSummary, `### Testabdeckung je Verzeichnis\n\n${table}\n\n${files}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
