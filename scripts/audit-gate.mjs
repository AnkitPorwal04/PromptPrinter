/**
 * The audit gate: `npm audit`, but separated by tree. Two trees, two rules.
 *
 * ─── The rule ───────────────────────────────────────────────────────────────
 * 1. **The shipped tree** (`npm audit --omit=dev`): every finding from "high"
 *    on fails the gate. No exceptions, no deadlines.
 * 2. **The rest, so development tools only** (lint, tests, build): a finding
 *    from "high" on fails the gate if a patched version exists (then it is
 *    raised). If there is none, the finding is **reported and doesn't block**:
 *    whoever can't fix a finding must not block every merge because of it, and a
 *    tool that is never shipped is not the place where it harms anyone.
 *
 * ─── Why it exists ──────────────────────────────────────────────────────────
 * The CI ran `npm audit --audit-level=high` and nothing else. That knows only
 * "clean" and "red". An advisory such as GHSA-vfj7-8cjw-p6xm for `braces`
 * (stack exhaustion on deeply nested glob patterns, CVSS 7.5) can appear with
 * `first_patched_version: null`: ALL versions are affected, there is no patched
 * one. Every push on every branch would then be red until upstream catches up.
 * A time-limited exception list (`ACCEPTED`, 30 days at most) was no solution
 * either: it would be extended monthly until somebody forgets it. So the tree
 * decides instead of a date.
 *
 * ─── Why two calls and not `--omit=dev` or a higher threshold ───────────────
 * `--omit=dev` alone would check only the shipped tree and silently let every
 * finding in the tools through, even one an update fixes. A threshold of
 * `critical` would let every future high finding through, even one in the
 * shipped tree. Two calls (everything, and without development dependencies)
 * separate the findings cleanly: what stands in the second is shipped.
 *
 * ─── How "no patched version" is recognised ─────────────────────────────────
 * At the affected package's node in the report (`vulnerabilities.<package>.range`):
 * `*` means every published version is affected. That is exactly the case
 * "nothing to upgrade to". The advisory's own range (`via[].range`) is no good
 * for that, `<=3.0.3` doesn't say whether a 3.0.4 exists. A finding without a
 * readable range counts as fixable, so as blocking: when in doubt the gate fails.
 *
 * Usage: node scripts/audit-gate.mjs        (also: npm run audit:gate)
 * Exit:  0 clean or only reported · 1 open findings ·
 *        2 audit not readable (registry unreachable): fails closed, never open.
 */

import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/** @type {Record<string, number>} */
const RANK = { info: 0, low: 1, moderate: 2, high: 3, critical: 4 };

/**
 * @typedef {{ id: string, pkg: string, severity: string, title: string, url: string, range: string }} Advisory
 */

/**
 * The actual advisories of an `npm audit --json` report.
 *
 * An entry under `vulnerabilities` is either affected by an advisory itself
 * (`via` contains an object) or only because it pulls in something affected
 * (`via` contains the package name as text). The latter are consequences, not
 * findings of their own: `eslint-config-next` stands in the report because it pulls in
 * `fast-glob`, which pulls in `micromatch`, which pulls in `braces`. So only what
 * appears as an object is counted, and `range` is the range of the node it
 * appears at (see above, "no patched version").
 *
 * @param {{ vulnerabilities?: Record<string, { range?: string, via?: unknown[] }> }} report
 * @returns {Advisory[]}
 */
export function advisoriesOf(report) {
  const found = new Map();
  for (const vulnerability of Object.values(report.vulnerabilities ?? {})) {
    for (const via of vulnerability.via ?? []) {
      if (typeof via !== "object" || via === null) continue;
      const advisory = /** @type {Record<string, unknown>} */ (via);
      const url = String(advisory.url ?? "");
      const id = url.split("/").pop() || String(advisory.source ?? "unbekannt");
      if (found.has(id)) continue;
      found.set(id, {
        id,
        pkg: String(advisory.name ?? "unbekannt"),
        severity: String(advisory.severity ?? "unknown"),
        title: String(advisory.title ?? ""),
        url,
        range: String(vulnerability.range ?? ""),
      });
    }
  }
  return [...found.values()];
}

/**
 * Every published version of the package is affected: nothing to upgrade to.
 * An empty or unreadable range counts as "there may be one", so not as without a fix.
 * @param {string} range
 */
export function isUnpatched(range) {
  const r = range.trim();
  return r === "*" || r === ">=0.0.0" || r === ">=0";
}

/**
 * @param {Parameters<typeof advisoriesOf>[0]} full  `npm audit --json`: all trees
 * @param {Parameters<typeof advisoriesOf>[0]} prod  `npm audit --omit=dev --json`: only what is shipped
 * @param {{ level?: string }} [options]
 * @returns {{ failing: (Advisory & { why: string })[], reported: Advisory[] }}
 */
export function evaluate(full, prod, options = {}) {
  const { level = "high" } = options;
  const threshold = RANK[level] ?? RANK.high;
  // An unknown severity counts as too high, not too low.
  const reaches = (/** @type {Advisory} */ a) => (RANK[a.severity] ?? RANK.critical) >= threshold;

  const prodFound = advisoriesOf(prod).filter(reaches);
  const prodIds = new Set(prodFound.map((a) => a.id));

  const failing = prodFound.map((a) => ({
    ...a,
    why: "im ausgelieferten Baum (npm audit --omit=dev), dort gibt es keine Ausnahmen",
  }));
  const reported = [];

  for (const advisory of advisoriesOf(full).filter(reaches)) {
    if (prodIds.has(advisory.id)) continue;
    if (isUnpatched(advisory.range)) reported.push(advisory);
    else failing.push({ ...advisory, why: "nur ein Entwicklungswerkzeug, aber es gibt eine gepatchte Version: anheben" });
  }

  return { failing, reported };
}

/** @param {string} command */
function runAudit(command) {
  const options = { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 };
  // On Windows npm is a .cmd file and needs a shell. The command then goes through as ONE string, not an argument list: Node warns
  // on `shell: true` with arguments (DEP0190), and there are none here that would need escaping.
  const result =
    process.platform === "win32"
      ? spawnSync(command, { ...options, shell: true })
      : spawnSync(command.split(" ")[0], command.split(" ").slice(1), options);
  // npm audit exits with 1 as soon as it finds something. So the exit code says nothing here, the report is read.
  try {
    const report = JSON.parse(result.stdout);
    if (report.error) throw new Error(report.error.summary ?? "npm audit meldet einen Fehler");
    return report;
  } catch (error) {
    console.error(
      `audit-gate: "${command}" lieferte keinen lesbaren Bericht ` +
        `(${error instanceof Error ? error.message : error}). Das Gate schlägt zu.`
    );
    if (result.stderr) console.error(result.stderr.trim());
    process.exit(2);
  }
}

function main() {
  const { failing, reported } = evaluate(runAudit("npm audit --json"), runAudit("npm audit --omit=dev --json"));

  for (const r of reported) {
    console.log(`  gemeldet, blockiert nicht  ${r.id}  ${r.pkg} (${r.severity})`);
    if (r.title) console.log(`    ${r.title}`);
    console.log(
      "    Nur ein Entwicklungswerkzeug, und jede Version des Pakets ist betroffen: es gibt nichts zum Anheben. " +
        "Gilt, bis das Paket oder das, was es einbindet, einen Fix bringt."
    );
  }
  for (const f of failing) {
    console.error(`  OFFEN  ${f.id}  ${f.pkg} (${f.severity}), ${f.why}`);
    if (f.title) console.error(`    ${f.title}`);
    if (f.url) console.error(`    ${f.url}`);
  }

  if (failing.length > 0) {
    console.error(`\naudit-gate: ${failing.length} Fund(e) ab Schwelle "high", die blockieren.`);
    process.exit(1);
  }
  console.log(
    reported.length > 0
      ? `\naudit-gate: sauber, ${reported.length} Fund(e) nur in Entwicklungswerkzeugen ohne gepatchte Version gemeldet (siehe oben).`
      : "\naudit-gate: sauber."
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
