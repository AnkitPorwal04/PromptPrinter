#!/usr/bin/env node
// After a run, runs the repo's gate in the worktree and records exit code and duration per step.
//   node eval/tools/gate.mjs --tag A-01 [--date 2026-10-26] [--eval-dir <folder>] [--steps typecheck,test]
//
// "Gate green" in the eval means typecheck, lint, test and build (eval/README.md, "Festlegung zum Gate"). `audit:gate` does
// not run: it depends on the day and says nothing about the agent's change. No step is piped through `tail` or `head`;
// the exit code is the step's own.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

const PLACEHOLDERS = {
  NEXT_PUBLIC_SUPABASE_URL: "https://placeholder.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "placeholder-anon-key",
};

const GATES = {
  "01-10": [
    ["typecheck", "npm run typecheck"],
    ["lint", "npm run lint"],
    ["test", "npm run test"],
    ["build", "npm run build", PLACEHOLDERS],
  ],
  11: [["test", "npm test"]],
  12: [
    ["typecheck", "npx tsc -p tsconfig.spec.json"],
    ["test", "npx vp test --run src/utils/cookie.test.ts src/helper/cookie/index.test.ts"],
  ],
};

function args() {
  const out = {};
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i += 2) out[a[i].replace(/^--/, "").replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = a[i + 1];
  return out;
}

function run(cwd, command, extraEnv) {
  return new Promise((done) => {
    const started = Date.now();
    const child = spawn(command, { cwd, shell: true, env: { ...process.env, ...extraEnv, CI: "1" }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("close", (code) => done({ code, output, seconds: Math.round((Date.now() - started) / 1000) }));
  });
}

const plain = (text) => text.replace(/\x1b\[[0-9;]*m/g, "");

async function main() {
  const opts = args();
  const tag = opts.tag;
  const id = tag.split("-")[1];
  const evalDir = resolve(opts.evalDir ?? process.env.PP_EVAL_DIR ?? join(REPO_ROOT, "..", "pp-eval"));
  const date = opts.date ?? new Date().toLocaleDateString("sv-SE");
  const worktree = join(evalDir, "runs", tag);
  const outDir = join(evalDir, "results-roh", date, tag);
  mkdirSync(outDir, { recursive: true });

  const steps = id === "11" ? GATES[11] : id === "12" ? GATES[12] : GATES["01-10"];
  const wanted = opts.steps?.split(",");
  const results = [];
  for (const [name, command, env] of steps) {
    if (wanted && !wanted.includes(name)) continue;
    let r = await run(worktree, command, env);
    let text = plain(r.output);
    // On Windows `next build` occasionally fails at the end with EBUSY while copying to `.next/standalone` although everything
    // compiled. That is not a code error: retry once, but record the attempt.
    let versuche = 1;
    if (name === "build" && r.code !== 0 && text.includes("EBUSY")) {
      writeFileSync(join(outDir, "gate-build-versuch1.log"), text);
      r = await run(worktree, command, env);
      text = plain(r.output);
      versuche = 2;
    }
    writeFileSync(join(outDir, `gate-${name}.log`), text);
    const tests = text.match(/^\s*Tests\s+(.+)$/m)?.[1] ?? null;
    results.push({ schritt: name, exit: r.code, sekunden: r.seconds, tests, versuche });
    console.log(JSON.stringify(results.at(-1)));
  }
  // With --steps only those are repeated: the other steps from the earlier run stay, and the new entry replaces the old one.
  let merged = results;
  if (wanted && existsSync(join(outDir, "gate.json"))) {
    const earlier = JSON.parse(readFileSync(join(outDir, "gate.json"), "utf8")).schritte;
    merged = [...earlier.filter((e) => !results.some((r) => r.schritt === e.schritt)), ...results];
    merged.sort((a, b) => steps.findIndex((s) => s[0] === a.schritt) - steps.findIndex((s) => s[0] === b.schritt));
  }
  const gruen = merged.length === steps.length && merged.every((r) => r.exit === 0);
  writeFileSync(join(outDir, "gate.json"), JSON.stringify({ gruen, schritte: merged }, null, 2));
  console.log(JSON.stringify({ tag, gruen }));
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
