/**
 * Reports the result of the daily audit (.github/workflows/audit.yml) as a GitHub issue: one that is created once, extended on
 * every further failure and closed as soon as everything is clean again.
 * ─── Why it exists ──────────────────────────────────────────────────────────
 * An advisory appears when it wants to: it turned the next, uninvolved push red, because `npm audit` ran only on pushes. The daily
 * run on main finds it BEFORE the next push. A scheduled run colours no commit, though, and the mail GitHub sends on a failed run
 * comes only if notifications for Actions are on. An issue is what the maintainer surely sees and what stays open until someone decides.
 * ─── What counts as a "problem" ─────────────────────────────────────────────
 * The audit failed: a finding that blocks (in the shipped tree or in a tool with a patched version), the registry was not
 * reachable, or the run never got as far as the audit. Findings only in development tools without a patched version
 * (scripts/audit-gate.mjs) stand in the log but are none: there would be nothing to decide, the issue would stay open until upstream catches up.
 * ─── One place that decides ─────────────────────────────────────────────────
 * `plan()` is pure and says only WHAT to do (create, extend, close, nothing). `run()` carries it out through a `gh` function
 * passed in, so the whole flow is testable without a network. Only `main()` knows the environment and the real `gh`. The issue
 * is recognised by its title, not by the label alone: an issue created by hand with the same label is never touched.
 * Usage (CI): AUDIT_STATUS=failure|success|skipped AUDIT_LOG=audit.log \
 *             AUDIT_SIMULATED=true|false GH_TOKEN=… node scripts/audit-issue.mjs
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const TITLE = "Audit: dependencies need a decision";
export const LABEL = "audit";
/** More doesn't fit in a readable issue, and the important part stands in the first lines. */
export const MAX_LOG_CHARS = 3000;

/** @param {Date | string} today */
function dayOf(today) {
  return (today instanceof Date ? today : new Date(today)).toISOString().slice(0, 10);
}

/**
 * What to do with the issue.
 * @param {{ failed: boolean, openIssue: number | null }} state
 * @returns {"create" | "comment" | "close" | "none"}
 */
export function plan({ failed, openIssue }) {
  if (failed) return openIssue === null ? "create" : "comment";
  return openIssue === null ? "none" : "close";
}

/** The log, shortened and defused so it doesn't leave the code block. */
export function excerpt(log) {
  const text = (log ?? "").trim();
  if (!text) return "(no log: the run never got as far as the audit, see the run)";
  const clipped = text.length > MAX_LOG_CHARS ? `${text.slice(0, MAX_LOG_CHARS)}\n… (truncated)` : text;
  // Advisory titles are foreign text. Three backticks in them would end the block and render the rest as Markdown.
  return clipped.replaceAll("```", "ʼʼʼ");
}

/**
 * @param {{
 *   log: string,
 *   runUrl: string,
 *   today: string,
 *   simulated: boolean,
 * }} input
 */
export function bodyFor({ log, runUrl, today, simulated }) {
  const lines = [];
  if (simulated) {
    lines.push(
      "> **Simulation.** This run was started by hand with `simulate_failure` to test the reporting path. There is no real finding.",
      ""
    );
  }
  lines.push(
    `### Status ${today}`,
    "",
    "The daily audit **failed**. Output of `npm run audit:gate`:",
    "",
    "```text",
    excerpt(log),
    "```",
    "",
    "Decide: raise to a patched version, or (only for a development tool without a patched version) do nothing, the gate then reports it without blocking.",
    "",
    `[View run](${runUrl})`
  );
  return lines.join("\n");
}

/**
 * Carries out the plan. `gh(args, stdin?)` returns the standard output or throws.
 * @param {{
 *   status: string,
 *   log: string,
 *   simulated: boolean,
 *   runUrl: string,
 *   today?: Date | string,
 *   gh: (args: string[], stdin?: string) => string,
 * }} input
 */
export function run({ status, log, simulated, runUrl, today = new Date(), gh }) {
  // Everything except an explicit "success" counts as a failure, also "skipped" (npm ci failed, the audit never ran): a run that checked nothing must never look green.
  const failed = status !== "success";
  const day = dayOf(today);

  const listed = JSON.parse(
    gh(["issue", "list", "--label", LABEL, "--state", "open", "--json", "number,title", "--limit", "50"]) || "[]"
  );
  const open = listed.find((issue) => issue.title === TITLE);
  const openIssue = open ? open.number : null;

  const action = plan({ failed, openIssue });

  if (action === "create") {
    // --force: creates the label or updates it, without failing on "already exists".
    gh(["label", "create", LABEL, "--force", "--color", "B60205", "--description", "Report from the daily dependency audit"]);
    gh(["issue", "create", "--title", TITLE, "--label", LABEL, "--body-file", "-"], bodyFor({ log, runUrl, today: day, simulated }));
  } else if (action === "comment") {
    gh(["issue", "comment", String(openIssue), "--body-file", "-"], bodyFor({ log, runUrl, today: day, simulated }));
  } else if (action === "close") {
    gh(["issue", "close", String(openIssue), "--comment", `${day}: the audit is clean again. [View run](${runUrl})`]);
  }
  return { action, failed };
}

function realGh(args, stdin) {
  const result = spawnSync("gh", args, { encoding: "utf8", input: stdin });
  if (result.status !== 0) {
    throw new Error(`gh ${args.slice(0, 2).join(" ")} endete mit ${result.status}: ${(result.stderr ?? "").trim()}`);
  }
  return result.stdout;
}

function main() {
  const { AUDIT_STATUS, AUDIT_LOG, AUDIT_SIMULATED, GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env;
  if (!AUDIT_STATUS) {
    console.error("audit-issue: AUDIT_STATUS fehlt.");
    process.exit(2);
  }
  const log = AUDIT_LOG && existsSync(AUDIT_LOG) ? readFileSync(AUDIT_LOG, "utf8") : "";
  const runUrl = `${GITHUB_SERVER_URL ?? "https://github.com"}/${GITHUB_REPOSITORY ?? ""}/actions/runs/${GITHUB_RUN_ID ?? ""}`;
  const { action } = run({
    status: AUDIT_STATUS,
    log,
    simulated: AUDIT_SIMULATED === "true",
    runUrl,
    gh: realGh,
  });
  console.log(`audit-issue: ${action}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
