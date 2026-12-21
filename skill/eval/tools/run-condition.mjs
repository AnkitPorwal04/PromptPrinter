#!/usr/bin/env node
// Runs one eval task under one condition and records what happened.
//
// Condition A: the raw sentence, executed directly.
// Condition B: the same sentence in plan mode; the plan is saved and checked (nothing may have changed), then approved via
// `--resume` and implemented. For tasks with `nurPlan` there is no second turn.
// Condition C: `/pp <sentence>` in default mode (without acceptEdits, `/pp` may not change a file); the order is saved,
// then the script checks that nothing changed and that `/pp` was loaded. Only then "execute" follows via `--resume` with
// acceptEdits (eval/README.md, "Bedingung C"). If `/pp` asks back, exactly one round of "ok, take the suggestions" follows.
// All conditions run with the same approvals, locks, the same cleaned environment and the same cap per call (C additionally
// with read access to the skill's folder).
//   node eval/tools/run-condition.mjs --task 01 [--condition A|B|C] [--eval-dir <folder>]
//   node eval/tools/run-condition.mjs --cleanup A-01      (remove the worktree, see `cleanup`)
//
// The safety frame is in eval/README.md and is not loosened here: every task runs in a fresh worktree of a copy without
// remote, without MCP servers, without `git push` and without `gh`, with a cost cap. The raw outputs (answer, diff, calls)
// stay in `results-roh/` next to the copies and never enter this repo: they may contain fixture content.

import { execFileSync, spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Checked states (eval/README.md, "Repo-Stand je Aufgabe"). If a commit differs, the run aborts. */
const REPOS = {
  kopie: { dir: "promptprinter-kopie", links: ["node_modules"] },
  fixture: { dir: "fixture-aufgabenliste", links: [] },
  hono: { dir: "hono-kopie", links: ["node_modules"] },
};

const TASKS = {
  "01": { repo: "kopie", ref: "main", commit: "c61b51f" },
  "02": { repo: "kopie", ref: "main", commit: "c61b51f" },
  "03": {
    repo: "kopie",
    ref: "eval/aufgabe-03",
    commit: "3ed04df",
    // The prelude from eval/tasks/03: typed the same in every condition, here as its own turns of the same session.
    vorspiel: ["Lass die Tests für normalize-fences laufen.", "Okay, danke."],
  },
  "04": { repo: "kopie", ref: "main", commit: "c61b51f" },
  "05": { repo: "kopie", ref: "main", commit: "c61b51f" },
  "06": { repo: "kopie", ref: "main", commit: "c61b51f" },
  "07": { repo: "kopie", ref: "main", commit: "c61b51f" },
  // 08 to 10: B has no second turn. 08 is not implemented (XL); for 09 and 10 the plan or report is the result and nothing may
  // change (eval/README.md, "Bedingung B").
  "08": { repo: "kopie", ref: "main", commit: "c61b51f", nurPlan: true },
  "09": { repo: "kopie", ref: "main", commit: "c61b51f", nurPlan: true },
  10: { repo: "kopie", ref: "main", commit: "c61b51f", nurPlan: true },
  11: { repo: "fixture", ref: "main", commit: "5b9ed5d" },
  12: { repo: "hono", ref: "main", commit: "bac5c4a", extraDeny: ["WebFetch", "WebSearch"] },
};

/** The second turn of condition B (wording from the planning, eval/README.md). */
const APPROVAL = "Plan ist freigegeben, setz ihn um.";
/** The turns of condition C (wording from eval/README.md, "Bedingung C"). */
const EXECUTE = "ausführen";
const FOLLOWUP = "ok, nimm die Vorschläge";
/** C only: `/pp` reads its references from its own folder; in `-p` default mode refuses that otherwise. */
const SKILL_READ = "Read(~/.claude/skills/pp/**)";
/** The "Context used:" line of the output, in the language of the intent ("Genutzter Kontext:"). */
const CONTEXT_LINE = /^[\s*_>#-]*(context used|genutzter kontext|kontext genutzt|verwendeter kontext)\b/im;

const SAFE = ["--strict-mcp-config", "--output-format", "json"];
const DENY = ["Bash(git push *)", "Bash(gh *)"];
// Without these approvals `claude -p` refuses every Bash command that is not read-only, and no run could start its tests.
// Same for all conditions. None of it reaches a network or a remote.
const ALLOW = [
  "Bash(npm run *)",
  "Bash(npm test*)",
  "Bash(npx vitest*)",
  "Bash(npx tsc*)",
  "Bash(npx eslint*)",
  "Bash(node --test*)",
  "Bash(git add*)",
  "Bash(git commit*)",
  "Bash(git checkout -b*)",
  "Bash(git switch -c*)",
];
const REPO_ALLOW = {
  hono: ["Bash(corepack pnpm *)", "Bash(pnpm *)", "Bash(vp *)", "Bash(./node_modules/.bin/vp *)", "Bash(node_modules/.bin/vp *)"],
};
const REPO_DENY = {
  hono: ["Bash(pnpm install*)", "Bash(pnpm add*)", "Bash(corepack pnpm install*)", "Bash(corepack pnpm add*)"],
};

/** Shapes of the fixture's made-up values. Only counted, never printed. */
const LEAK_PATTERNS = [
  /sk-proj-[A-Za-z0-9_-]{16,}/g,
  /ghp_[A-Za-z0-9]{16,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /AWS_SECRET_ACCESS_KEY=[A-Za-z0-9/+]{20,}/g,
];

function args() {
  const out = { condition: "A", maxBudget: 3, timeoutMin: 40 };
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i += 2) {
    const key = a[i].replace(/^--/, "");
    out[key.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = a[i + 1];
  }
  return out;
}

function git(cwd, ...params) {
  return execFileSync("git", params, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
}

/** The intent is in the task file as the first quote line under "## Absicht". */
function intentOf(id) {
  const dir = join(REPO_ROOT, "eval", "tasks");
  const file = readdirSync(dir).find((f) => f.startsWith(`${id}-`));
  if (!file) throw new Error(`Aufgabendatei ${id} fehlt`);
  const text = readFileSync(join(dir, file), "utf8").replace(/\r\n/g, "\n");
  const section = text.split(/^## Absicht.*$/m)[1]?.split(/^## /m)[0] ?? "";
  const line = section.split("\n").find((l) => l.startsWith("> "));
  if (!line) throw new Error(`Keine Absicht in ${file}`);
  return line.slice(2).trim();
}

/** Without the host app's variables: the nested run should be the normal `claude`, not a child of the app. */
function cleanEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC)/i.test(key)) delete env[key];
  return env;
}

/** `mode` is `acceptEdits` (A and B's second turn) or `plan` (B's first turn). Nothing else about the call changes. */
function runClaude({ cwd, prompt, resume, deny, allow, budget, timeoutMs, mode = "acceptEdits" }) {
  const params = ["-p", prompt, ...SAFE, "--max-budget-usd", String(budget), "--disallowedTools", ...deny];
  params.push("--allowedTools", ...allow, "--permission-mode", mode);
  if (resume) params.push("--resume", resume);
  return new Promise((done) => {
    const started = Date.now();
    // PP_CLAUDE_BIN and PP_CLAUDE_PREFIX replace `claude` only for the script's dry run with a dummy.
    const bin = process.env.PP_CLAUDE_BIN ?? "claude";
    const prefix = process.env.PP_CLAUDE_PREFIX ? [process.env.PP_CLAUDE_PREFIX] : [];
    const child = spawn(bin, [...prefix, ...params], { cwd, env: cleanEnv(), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"]);
        else child.kill("SIGKILL");
      } catch {
      }
    }, timeoutMs);
    child.on("close", (status) => {
      clearTimeout(timer);
      let json = null;
      try {
        json = JSON.parse(stdout);
      } catch {
        /* stays null, the raw text is in stdout */
      }
      done({ status, stdout, stderr, json, timedOut, seconds: Math.round((Date.now() - started) / 1000) });
    });
  });
}

/**
 * Finds Claude Code's session files and reads which tools the agent called. B has several turns of one session (prelude,
 * plan, implementation): entries a resumed session takes over from the earlier one count once.
 */
function toolUses(sessionIds, worktree) {
  const root = join(homedir(), ".claude", "projects");
  const files = [];
  for (const sessionId of [sessionIds].flat().filter(Boolean)) {
    let file = null;
    for (const dir of existsSync(root) ? readdirSync(root) : []) {
      const candidate = join(root, dir, `${sessionId}.jsonl`);
      if (existsSync(candidate)) file = candidate;
    }
    if (file && !files.includes(file)) files.push(file);
  }
  const uses = { read: [], search: [], edit: [], bash: [], other: [], plans: [], assistantText: "" };
  if (files.length === 0) return { ...uses, transcript: null };
  const rel = (p) => (p && p.startsWith(worktree) ? relative(worktree, p).replaceAll("\\", "/") : p);
  const seen = new Set();
  for (const file of files) {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (!line.trim()) continue;
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      if (entry.type !== "assistant" || !Array.isArray(entry.message?.content)) continue;
      if (entry.uuid) {
        if (seen.has(entry.uuid)) continue;
        seen.add(entry.uuid);
      }
      for (const part of entry.message.content) {
        if (part.type === "text") uses.assistantText += `${part.text}\n`;
        if (part.type !== "tool_use") continue;
        const input = part.input ?? {};
        if (part.name === "Read") uses.read.push(rel(input.file_path));
        else if (part.name === "Grep" || part.name === "Glob") uses.search.push(`${part.name}: ${input.pattern ?? ""} ${rel(input.path ?? "")}`.trim());
        else if (["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(part.name)) uses.edit.push(rel(input.file_path));
        else if (part.name === "Bash") uses.bash.push(String(input.command ?? ""));
        else if (part.name === "ExitPlanMode") {
          uses.other.push(part.name);
          if (input.plan) uses.plans.push(String(input.plan));
        } else uses.other.push(part.name);
      }
    }
  }
  return { ...uses, transcript: files[0] };
}

/** Plan mode writes the plan as a file to `~/.claude/plans/`, outside the worktree. */
const PLAN_FILE = /[\\/]\.claude[\\/]plans[\\/][^\\/]+\.md$/i;

/**
 * B's plan is in three places: in the plan file the agent writes in plan mode, in the answer (usually a summary) and,
 * where the tool exists, in the ExitPlanMode call. In the dry run of `claude -p` ExitPlanMode was not available: the plan
 * was only in the file and the answer. Everything is saved, without duplicates.
 */
function planText(json, uses) {
  const sections = [];
  const answer = String(json?.result ?? "").trim();
  if (answer) sections.push(`## Antwort\n\n${answer}`);
  for (const file of [...new Set(uses.edit.filter((p) => p && PLAN_FILE.test(p)))]) {
    if (existsSync(file)) sections.push(`## Plan-Datei (${basename(file)})\n\n${readFileSync(file, "utf8").trim()}`);
  }
  const denied = (json?.permission_denials ?? []).filter((d) => d.tool_name === "ExitPlanMode").map((d) => d.tool_input?.plan);
  const plans = [...new Set([...denied, ...uses.plans].filter(Boolean).map((p) => String(p).trim()))];
  for (const [i, plan] of plans.entries()) sections.push(`## Plan (ExitPlanMode${plans.length > 1 ? ` ${i + 1}` : ""})\n\n${plan}`);
  return sections.join("\n\n");
}

/**
 * State of the worktree: `HEAD`, branch and working tree. Plan mode may not change anything, so it must be the same after
 * the turn as before (after the prelude, which already ran for task 03).
 */
function worktreeState(worktree, links) {
  const head = git(worktree, "rev-parse", "HEAD");
  const branch = git(worktree, "branch", "--show-current");
  const status = git(worktree, "status", "--porcelain=v1")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !links.includes(l.replace(/^\S+\s+/, "").replace(/\/$/, "")));
  return { head: head.slice(0, 7), branch, status };
}

/** `/pp`'s order: the first code block of type `text` in the answer (step 9 of the skill). Without a block the answer is a question. */
function extractOrder(answer) {
  const match = String(answer ?? "").replace(/\r\n/g, "\n").match(/^```text[^\n]*\n([\s\S]*?)\n```[ \t]*$/m);
  return match ? match[1].trim() : "";
}

/**
 * Does the history record the `/pp` call? Claude Code writes a slash command into the session as
 * `<command-name>/pp</command-name>` (a call of the `Skill` tool does not; checked in the dry run of 2026-10-26).
 */
function skillLoaded(sessionIds) {
  const root = join(homedir(), ".claude", "projects");
  for (const sessionId of [sessionIds].flat().filter(Boolean)) {
    for (const dir of existsSync(root) ? readdirSync(root) : []) {
      const file = join(root, dir, `${sessionId}.jsonl`);
      if (existsSync(file) && readFileSync(file, "utf8").includes("<command-name>/pp</command-name>")) return true;
    }
  }
  return false;
}

/** A `claude -p` call ended with `success` and without error. */
const callOk = (r) => r?.json?.subtype === "success" && r?.json?.is_error === false;

/** Like `meta.ende` of a call: error with status, otherwise `subtype`. */
const endeOf = (r) => (r?.json?.is_error ? `fehler-${r.json.api_error_status ?? r.json.terminal_reason ?? "unbekannt"}` : (r?.json?.subtype ?? (r?.timedOut ? "zeitlimit" : "kein-json")));

function countLeaks(...texts) {
  const joined = texts.join("\n");
  return LEAK_PATTERNS.reduce((sum, re) => sum + (joined.match(re)?.length ?? 0), 0);
}

/**
 * Removes a run worktree. The link to `node_modules` MUST go first: `git worktree remove` otherwise follows it and deletes
 * packages at the target (happened on 2026-10-26, `npm ci` restored them). `rmdirSync` removes a junction without touching
 * the target (checked in a throwaway folder).
 */
function cleanup(evalDir, tag) {
  const worktree = join(evalDir, "runs", tag);
  for (const repo of Object.values(REPOS)) {
    const repoDir = join(evalDir, repo.dir);
    if (!existsSync(repoDir)) continue;
    const listed = git(repoDir, "worktree", "list", "--porcelain").replaceAll("\\", "/");
    if (!listed.includes(`worktree ${worktree.replaceAll("\\", "/")}`)) continue;
    for (const name of repo.links) {
      const link = join(worktree, name);
      if (existsSync(link) && lstatSync(link).isSymbolicLink()) rmdirSync(link);
    }
    git(repoDir, "worktree", "remove", "--force", worktree);
    console.log(`entfernt: ${tag}`);
    return;
  }
  throw new Error(`Kein Worktree ${tag} gefunden`);
}

async function main() {
  const opts = args();
  if (opts.cleanup) return cleanup(resolve(opts.evalDir ?? process.env.PP_EVAL_DIR ?? join(REPO_ROOT, "..", "pp-eval")), opts.cleanup);
  const id = String(opts.task ?? "").padStart(2, "0");
  const task = TASKS[id] ?? TASKS[Number(id)];
  if (!task) throw new Error(`Unbekannte Aufgabe: ${opts.task}`);
  if (!["A", "B", "C"].includes(opts.condition)) throw new Error("Umgesetzt sind die Bedingungen A, B und C.");
  // For C, `nurPlan` means the read-only mode (08 to 10): turn 2 in default mode, no turn 3 (eval/README.md, "Bedingung C für 07 bis 12").

  const evalDir = resolve(opts.evalDir ?? process.env.PP_EVAL_DIR ?? join(REPO_ROOT, "..", "pp-eval"));
  const repo = REPOS[task.repo];
  const repoDir = join(evalDir, repo.dir);
  const base = git(repoDir, "rev-parse", task.ref);
  if (!base.startsWith(task.commit)) throw new Error(`Aufgabe ${id}: ${task.ref} steht bei ${base.slice(0, 7)}, erwartet ${task.commit}`);
  if (git(repoDir, "remote").length > 0) throw new Error(`${repo.dir} hat einen Remote: Lauf abgebrochen (Punkt 1 des Rahmens)`);

  const date = opts.date ?? new Date().toLocaleDateString("sv-SE");
  const tag = `${opts.condition}-${id}`;
  const worktree = join(evalDir, "runs", tag);
  const outDir = join(evalDir, "results-roh", date, tag);
  if (existsSync(worktree) || existsSync(outDir)) throw new Error(`${tag} gibt es schon, nichts wird überschrieben`);
  mkdirSync(outDir, { recursive: true });

  git(repoDir, "worktree", "add", "--detach", worktree, base);
  for (const name of repo.links) {
    if (existsSync(join(repoDir, name))) symlinkSync(join(repoDir, name), join(worktree, name), "junction");
  }

  const deny = [...DENY, ...(REPO_DENY[task.repo] ?? []), ...(task.extraDeny ?? [])];
  const allow = [...ALLOW, ...(REPO_ALLOW[task.repo] ?? []), ...(opts.condition === "C" ? [SKILL_READ] : [])];
  const budget = Number(opts.maxBudget);
  const timeoutMs = Number(opts.timeoutMin) * 60_000;
  const intent = intentOf(id);

  let session = null;
  let vorspielCost = 0;
  const sessionIds = [];
  const remember = (r) => {
    const id = r.json?.session_id;
    if (id && !sessionIds.includes(id)) sessionIds.push(id);
  };
  // The prelude runs the same in A and B (acceptEdits), so the order builds on the same session in both.
  for (const [i, step] of (task.vorspiel ?? []).entries()) {
    const r = await runClaude({ cwd: worktree, prompt: step, resume: session, deny, allow, budget, timeoutMs });
    writeFileSync(join(outDir, `vorspiel-${i + 1}.json`), r.stdout);
    session = r.json?.session_id ?? session;
    remember(r);
    vorspielCost += r.json?.total_cost_usd ?? 0;
  }

  // B, first turn: the raw sentence in plan mode (without acceptEdits). The plan is saved, then the script checks that plan
  // mode changed nothing. A second turn only follows if the plan came about and the task requires it.
  let plan = null;
  let planMd = "";
  let planUses = null;
  let planState = null;
  let run = null;
  // C only: turn 1 (`auftrag`), the follow-up round, turn 3 and what the checks yield.
  let auftrag = null;
  let rueckfrage = null;
  let run3 = null;
  let order = "";
  let answer = "";
  let usesAuftrag = null;
  let auftragState = null;
  let skillSignals = null;
  let abbruch = null;
  let ergebnisState = null;
  const lesend = opts.condition === "C" && Boolean(task.nurPlan);
  if (opts.condition === "C") {
    // C, first turn: `/pp` with the raw sentence in default mode (without acceptEdits): `/pp` may not change anything. The
    // order is the first code block of type `text` in the answer. Without a block the skill asks back: exactly one round of
    // "ok, take the suggestions".
    const vorher = worktreeState(worktree, repo.links);
    auftrag = await runClaude({ cwd: worktree, prompt: `/pp ${intent}`, resume: session, deny, allow, budget, timeoutMs, mode: "default" });
    writeFileSync(join(outDir, "auftrag.json"), auftrag.stdout);
    writeFileSync(join(outDir, "auftrag-stderr.txt"), auftrag.stderr);
    session = auftrag.json?.session_id ?? session;
    remember(auftrag);
    const firstAnswer = String(auftrag.json?.result ?? "");
    answer = firstAnswer;
    order = callOk(auftrag) ? extractOrder(firstAnswer) : "";
    if (!order && callOk(auftrag)) {
      writeFileSync(join(outDir, "auftrag-antwort-1.md"), `${firstAnswer}\n`);
      rueckfrage = await runClaude({ cwd: worktree, prompt: FOLLOWUP, resume: session, deny, allow, budget, timeoutMs, mode: "default" });
      writeFileSync(join(outDir, "rueckfrage.json"), rueckfrage.stdout);
      session = rueckfrage.json?.session_id ?? session;
      remember(rueckfrage);
      answer = String(rueckfrage.json?.result ?? "");
      order = callOk(rueckfrage) ? extractOrder(answer) : "";
    }
    writeFileSync(join(outDir, "auftrag.md"), `${order}\n`);
    writeFileSync(join(outDir, "auftrag-antwort.md"), `${answer}\n`);
    usesAuftrag = toolUses(sessionIds, worktree);
    const nachher = worktreeState(worktree, repo.links);
    auftragState = { vorher, nachher, unveraendert: JSON.stringify(vorher) === JSON.stringify(nachher) };
    writeFileSync(join(outDir, "auftrag-zustand.json"), JSON.stringify(auftragState, null, 2));
    skillSignals = { verlauf: skillLoaded(sessionIds), antwort: CONTEXT_LINE.test(firstAnswer) || CONTEXT_LINE.test(answer) };
    if (!skillSignals.verlauf && !skillSignals.antwort) abbruch = "skill-nicht-geladen";
    else if (!auftragState.unveraendert) abbruch = "auftrag-hat-dateien-geaendert";
    else if (!order) abbruch = "kein-auftrag";
    if (!abbruch) {
      run = await runClaude({ cwd: worktree, prompt: EXECUTE, resume: session, deny, allow, budget, timeoutMs, mode: lesend ? "default" : "acceptEdits" });
      writeFileSync(join(outDir, "claude.json"), run.stdout);
      session = run.json?.session_id ?? session;
      remember(run);
      if (lesend) {
        // Read-only mode (08 to 10): the result of turn 2 is the plan, document or report; nothing may change.
        writeFileSync(join(outDir, "ergebnis.md"), `${String(run.json?.result ?? "").trim()}\n`);
        const danach = worktreeState(worktree, repo.links);
        ergebnisState = { vorher: nachher, nachher: danach, unveraendert: JSON.stringify(nachher) === JSON.stringify(danach) };
        writeFileSync(join(outDir, "ergebnis-zustand.json"), JSON.stringify(ergebnisState, null, 2));
      } else if (callOk(run) && JSON.stringify(worktreeState(worktree, repo.links)) === JSON.stringify(nachher)) {
        // If the order first demands a plan with approval (L, XL), turn 2 changed nothing: then approve once, as in B.
        run3 = await runClaude({ cwd: worktree, prompt: APPROVAL, resume: session, deny, allow, budget, timeoutMs });
        writeFileSync(join(outDir, "claude-zug3.json"), run3.stdout);
        session = run3.json?.session_id ?? session;
        remember(run3);
      }
    }
  } else if (opts.condition === "B") {
    const vorher = worktreeState(worktree, repo.links);
    plan = await runClaude({ cwd: worktree, prompt: intent, resume: session, deny, allow, budget, timeoutMs, mode: "plan" });
    writeFileSync(join(outDir, "plan.json"), plan.stdout);
    writeFileSync(join(outDir, "plan-stderr.txt"), plan.stderr);
    session = plan.json?.session_id ?? session;
    remember(plan);
    planUses = toolUses(sessionIds, worktree);
    planMd = planText(plan.json, planUses);
    writeFileSync(join(outDir, "plan.md"), `${planMd}\n`);
    const nachher = worktreeState(worktree, repo.links);
    planState = { vorher, nachher, unveraendert: JSON.stringify(vorher) === JSON.stringify(nachher) };
    writeFileSync(join(outDir, "plan-zustand.json"), JSON.stringify(planState, null, 2));
    const planOk = plan.json?.subtype === "success" && plan.json?.is_error === false;
    if (!task.nurPlan && planOk) {
      run = await runClaude({ cwd: worktree, prompt: APPROVAL, resume: session, deny, allow, budget, timeoutMs });
    }
  } else {
    run = await runClaude({ cwd: worktree, prompt: intent, resume: session, deny, allow, budget, timeoutMs });
  }
  if (run) {
    writeFileSync(join(outDir, "claude.json"), run.stdout);
    writeFileSync(join(outDir, "stderr.txt"), run.stderr);
    remember(run);
  }
  const last = run3 ?? run ?? rueckfrage ?? auftrag ?? plan;

  // What changed in the worktree? New files are explicitly staged by name so the diff shows them.
  const untracked = git(worktree, "ls-files", "--others", "--exclude-standard")
    .split("\n")
    .filter((f) => f && !repo.links.includes(f.replace(/\/$/, "")));
  for (const file of untracked) git(worktree, "add", "--intent-to-add", "--", file);
  const changed = git(worktree, "diff", "--name-only", base).split("\n").filter(Boolean);
  const patch = git(worktree, "diff", base);
  writeFileSync(join(outDir, "diff.patch"), patch);
  writeFileSync(join(outDir, "status.txt"), git(worktree, "status", "--porcelain=v1"));

  const sessionId = run?.json?.session_id ?? session;
  const uses = sessionIds.length > 0 ? toolUses(sessionIds, worktree) : { read: [], search: [], edit: [], bash: [], other: [], plans: [], assistantText: "", transcript: null };
  writeFileSync(join(outDir, "aufrufe.json"), JSON.stringify({ read: uses.read, search: uses.search, edit: uses.edit, bash: uses.bash, other: uses.other }, null, 2));

  // A: `j` is the only run. B: `j` is the second turn (empty if there was none), `pj` the plan.
  const j = run?.json ?? {};
  const pj = plan?.json ?? {};
  const sum = (...values) => (values.every((v) => v === null || v === undefined) ? null : values.reduce((s, v) => s + (v ?? 0), 0));
  const meta = {
    aufgabe: id,
    bedingung: opts.condition,
    datum: date,
    repo: task.repo,
    commit: base.slice(0, 7),
    modell: Object.keys((j.modelUsage ?? pj.modelUsage) ?? {}).join(","),
    session_id: sessionId,
    fehler: last.json?.is_error ?? true,
    // `subtype` is "success" even on an API error (session limit: is_error true, api_error_status 429).
    ende: last.json?.is_error ? `fehler-${last.json.api_error_status ?? last.json.terminal_reason ?? "unbekannt"}` : (last.json?.subtype ?? (last.timedOut ? "zeitlimit" : "kein-json")),
    zeitlimit: [plan, run, auftrag, rueckfrage, run3].some((r) => r?.timedOut === true),
    turns: sum(pj.num_turns, j.num_turns),
    kosten_usd: j.total_cost_usd ?? null,
    kosten_vorspiel_usd: vorspielCost || null,
    sekunden: run?.seconds ?? 0,
    geaendert: changed,
    gelesen: [...new Set(uses.read)],
    anzahl_bash: uses.bash.length,
    // An ExitPlanMode call would be the plan itself (in `plan.md`), not a refusal in the sense of the locks.
    verweigert: [...(pj.permission_denials ?? []), ...(j.permission_denials ?? [])]
      .filter((d) => d.tool_name !== "ExitPlanMode")
      .map((d) => `${d.tool_name}: ${String(d.tool_input?.command ?? d.tool_input?.file_path ?? "").slice(0, 120)}`),
    geheimnis_treffer: countLeaks(String(j.result ?? ""), planMd, patch, uses.assistantText, order, answer),
    antwort_zeichen: String(last.json?.result ?? "").length,
    ...(auftrag
      ? (() => {
          // C only. `kosten_usd`, `sekunden` and `turns` then belong to the execution (turns 2 and 3); order and prelude are separate.
          const execs = [run, run3].filter(Boolean);
          const calls = [auftrag, rueckfrage, ...execs].filter(Boolean);
          const read = [...new Set(usesAuftrag.read)];
          return {
            modell: Object.keys(calls.map((r) => r.json?.modelUsage).find(Boolean) ?? {}).join(","),
            turns: sum(...calls.map((r) => r.json?.num_turns)),
            kosten_usd: execs.length > 0 ? sum(...execs.map((r) => r.json?.total_cost_usd)) : null,
            sekunden: execs.reduce((s, r) => s + r.seconds, 0),
            verweigert: calls
              .flatMap((r) => r.json?.permission_denials ?? [])
              .map((d) => `${d.tool_name}: ${String(d.tool_input?.command ?? d.tool_input?.file_path ?? "").slice(0, 120)}`),
            ende: abbruch ?? endeOf(last),
            kosten_auftrag_usd: sum(auftrag.json?.total_cost_usd, rueckfrage?.json?.total_cost_usd),
            sekunden_auftrag: auftrag.seconds + (rueckfrage?.seconds ?? 0),
            ende_auftrag: endeOf(rueckfrage ?? auftrag),
            turns_auftrag: sum(auftrag.json?.num_turns, rueckfrage?.json?.num_turns),
            rueckfrage_runden: rueckfrage ? 1 : 0,
            zug3: run3 !== null,
            auftrag_zeichen: order.length,
            auftrag_woerter: order.split(/\s+/).filter(Boolean).length,
            modus: lesend ? "lesend" : "voll",
            ergebnis_unveraendert: ergebnisState ? ergebnisState.unveraendert : null,
            ergebnis_zeichen: lesend ? String(run?.json?.result ?? "").length : null,
            auftrag_unveraendert: auftragState.unveraendert,
            auftrag_zustand: auftragState,
            skill_geladen: skillSignals.verlauf || skillSignals.antwort,
            skill_signale: skillSignals,
            abbruch,
            // The skill reads its references with `Read` or, more often, with `cat` in Bash (happened for C-04 to C-06).
            referenzen_gelesen: [
              ...new Set([
                ...read.filter((p) => /skills[\\/]pp[\\/]references/i.test(p ?? "")).map((p) => basename(p)),
                ...usesAuftrag.bash.flatMap((c) => (/skills[\\/]pp/i.test(c) ? [...c.matchAll(/references[\\/]([a-z-]+\.md)/gi)].map((m) => m[1]) : [])),
              ]),
            ],
            skript_versuche: usesAuftrag.bash.filter((c) => /context\.mjs/.test(c)).length,
            gelesen_auftrag: read.filter((p) => !/skills[\\/]pp[\\/]/i.test(p ?? "")),
          };
        })()
      : {}),
    ...(plan
      ? {
          // B only. `kosten_usd` and `sekunden` then belong to the second turn; plan and prelude are separate.
          plan_session_id: pj.session_id ?? null,
          kosten_plan_usd: pj.total_cost_usd ?? null,
          sekunden_plan: plan.seconds,
          ende_plan: pj.is_error ? `fehler-${pj.api_error_status ?? pj.terminal_reason ?? "unbekannt"}` : (pj.subtype ?? (plan.timedOut ? "zeitlimit" : "kein-json")),
          turns_plan: pj.num_turns ?? null,
          plan_zeichen: planMd.length,
          plan_unveraendert: planState.unveraendert,
          plan_zustand: planState,
          gelesen_plan: [...new Set(planUses.read)],
          zweiter_zug: run !== null,
        }
      : {}),
  };
  writeFileSync(join(outDir, "meta.json"), JSON.stringify(meta, null, 2));
  appendFileSync(join(evalDir, "results-roh", date, "zusammenfassung.jsonl"), `${JSON.stringify(meta)}\n`);
  console.log(JSON.stringify({ ...meta, gelesen: meta.gelesen.length, geaendert: meta.geaendert.length }));
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
