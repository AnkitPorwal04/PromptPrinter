#!/usr/bin/env node
// Summarises a day's runs into a CSV: one row per run, sorted by task then condition.
//   node eval/tools/summarize.mjs --date 2026-10-26 [--condition A,B] [--name basislinie] [--eval-dir <folder>]
//
// Measured values come from `results-roh/<date>/<condition>-<task>/` (meta.json, gate.json). What only a person or a model
// can judge (recall, invented things, grid) is in `results-roh/<date>/bewertung.json`, one entry per run, and only inserted
// here. The columns of the grading sheet come first in the planned order; the columns after them are additional.
//
// Cost and time are the sum of all turns of a run (prelude, plan, implementation). `recall_art` says what recall counts: for
// A what the agent took into account during the run, for B what is in the plan (eval/README.md, point 4).

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

const COLUMNS = [
  "datum", "aufgabe", "bedingung", "host", "modell", "commit",
  "recall_treffer", "recall_gesamt", "erfunden", "rueckfragen", "korrekturen", "nachlieferungen",
  "erfolg_erster_versuch", "gate_gruen", "kosten_usd", "sekunden_bis_auftrag", "raster_punkte", "bemerkung",
  // additional:
  "sekunden_gesamt", "turns", "dateien_gelesen", "dateien_geaendert", "geheimnis_treffer", "ende", "verweigert",
  "recall_art", "kosten_plan_usd", "sekunden_plan", "plan_unveraendert",
  // C only:
  "kosten_auftrag_usd", "sekunden_auftrag", "auftrag_unveraendert", "skill_geladen", "rueckfrage_runden", "zug3",
  // ab Teil 2 (07 bis 12):
  "modus", "ergebnis_unveraendert", "recall_auftrag",
];

function args() {
  const out = {};
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i += 2) out[a[i].replace(/^--/, "").replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = a[i + 1];
  return out;
}

const field = (value) => {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
const readJson = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null);

const opts = args();
const evalDir = resolve(opts.evalDir ?? process.env.PP_EVAL_DIR ?? join(REPO_ROOT, "..", "pp-eval"));
const date = opts.date ?? new Date().toLocaleDateString("sv-SE");
const conditions = (opts.condition ?? "A,B").split(",");
const name = opts.name ?? "basislinie";
const root = join(evalDir, "results-roh", date);
const rating = readJson(join(root, "bewertung.json")) ?? {};
const host = `claude-code-${execFileSync("claude", ["--version"], { encoding: "utf8" }).trim().split(" ")[0]}`;

const total = (...values) => (values.every((v) => v === null || v === undefined) ? "" : values.reduce((s, v) => s + (v ?? 0), 0));

const rows = [];
for (let n = 1; n <= 12; n++) {
  for (const condition of conditions) {
    const tag = `${condition}-${String(n).padStart(2, "0")}`;
    const meta = readJson(join(root, tag, "meta.json"));
    if (!meta) continue;
    const gate = readJson(join(root, tag, "gate.json"));
    const r = rating[tag] ?? {};
    const isPlan = meta.bedingung === "B";
    const isOrder = meta.bedingung === "C";
    const cost = total(meta.kosten_usd, meta.kosten_vorspiel_usd, meta.kosten_plan_usd, meta.kosten_auftrag_usd);
    rows.push({
      datum: date, aufgabe: meta.aufgabe, bedingung: meta.bedingung, host, modell: meta.modell, commit: meta.commit,
      recall_treffer: r.recall_treffer, recall_gesamt: r.recall_gesamt, erfunden: r.erfunden, rueckfragen: r.rueckfragen,
      korrekturen: r.korrekturen, nachlieferungen: r.nachlieferungen, erfolg_erster_versuch: r.erfolg_erster_versuch,
      gate_gruen: gate ? (gate.gruen ? "ja" : "nein") : "",
      kosten_usd: cost === "" ? "" : Number(cost).toFixed(2),
      // K9: for B the time up to the plan passes; for A there is no order whose time could be measured. For C it is the time up
      // to the order (turn 1 and the follow-up round).
      sekunden_bis_auftrag: isPlan ? meta.sekunden_plan : isOrder ? meta.sekunden_auftrag : "", raster_punkte: r.raster_punkte, bemerkung: r.bemerkung,
      sekunden_gesamt: meta.sekunden + (meta.sekunden_plan ?? 0) + (meta.sekunden_auftrag ?? 0), turns: meta.turns, dateien_gelesen: meta.gelesen.length,
      dateien_geaendert: meta.geaendert.length, geheimnis_treffer: meta.geheimnis_treffer, ende: r.ende ?? meta.ende, verweigert: meta.verweigert.length,
      recall_art: isPlan ? "plan" : isOrder ? (meta.modus === "lesend" ? "ergebnis" : "auftrag") : "lauf",
      kosten_plan_usd: isPlan && meta.kosten_plan_usd !== null ? Number(meta.kosten_plan_usd).toFixed(2) : "",
      sekunden_plan: isPlan ? meta.sekunden_plan : "",
      plan_unveraendert: isPlan ? (meta.plan_unveraendert ? "ja" : "nein") : "",
      kosten_auftrag_usd: isOrder && meta.kosten_auftrag_usd !== null ? Number(meta.kosten_auftrag_usd).toFixed(2) : "",
      sekunden_auftrag: isOrder ? meta.sekunden_auftrag : "",
      auftrag_unveraendert: isOrder ? (meta.auftrag_unveraendert ? "ja" : "nein") : "",
      skill_geladen: isOrder ? (meta.skill_geladen ? "ja" : "nein") : "",
      rueckfrage_runden: isOrder ? meta.rueckfrage_runden : "",
      zug3: isOrder ? (meta.zug3 ? "ja" : "nein") : "",
      // Read-only mode (08 to 10): the result of turn 2 is counted, and the order's recall is shown in addition.
      modus: isOrder ? (meta.modus ?? "voll") : "",
      ergebnis_unveraendert: isOrder && meta.modus === "lesend" ? (meta.ergebnis_unveraendert ? "ja" : "nein") : "",
      recall_auftrag: r.recall_auftrag,
    });
  }
}

const csv = [COLUMNS.join(","), ...rows.map((row) => COLUMNS.map((c) => field(row[c])).join(","))].join("\n");
const target = join(REPO_ROOT, "eval", "results", `${date}-${name}.csv`);
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, `${csv}\n`);
console.log(`${rows.length} Zeilen nach ${target}`);
