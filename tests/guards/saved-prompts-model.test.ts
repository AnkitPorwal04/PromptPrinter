import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Data model of the saved prompts (#140, migration 0049).
// The table was called `generations` as long as there was a generation pipeline. It is called `saved_prompts`, and the remains of
// the pipeline (columns, `projects.status`, the plan `team`) are gone. Without this guard the old name would sneak back through a
// copied query, and the query would then run in production against a table that doesn't exist.

const SRC = join(__dirname, "..", "..", "src");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const files = sourceFiles(SRC).map((path) => ({
  path: path.slice(SRC.length + 1).replaceAll("\\", "/"),
  text: readFileSync(path, "utf8"),
}));

describe("Datenmodell der gespeicherten Prompts", () => {
  it("nennt die Tabelle nirgends mehr `generations`", () => {
    const offenders = files
      .filter(({ text }) => /["'`]generations["'`]/.test(text))
      .map(({ path }) => path);
    expect(offenders, "Diese Dateien fragen `generations` ab:\n  " + offenders.join("\n  ")).toEqual([]);
  });

  it("liest keine Spalte der alten Pipeline aus saved_prompts", () => {
    const offenders = files
      .filter(({ text }) => /saved_prompts[\s\S]{0,400}\b(tokens_in|tokens_out|latency_ms)\b/.test(text))
      .map(({ path }) => path);
    expect(offenders, offenders.join("\n  ")).toEqual([]);
  });

  // A column list is a string, the type checker doesn't see it: `getProject()` still requested `status` when the column was already
  // gone, and the project page didn't load (the browser test in the CI found it, no unit test with mocked Supabase).
  it("fordert `projects.status` nirgends mehr an", () => {
    const offenders = files
      .filter(({ text }) => /from\(\s*["']projects["']\s*\)[\s\S]{0,300}?\.select\(\s*["'`][^"'`]*\bstatus\b/.test(text))
      .map(({ path }) => path);
    expect(offenders, "Diese Dateien lesen `projects.status`:\n  " + offenders.join("\n  ")).toEqual([]);

    const project = files.find(({ path }) => path === "server/project.ts")!.text;
    expect(project).not.toMatch(/\bstatus\b/);
  });

  it("kennt nur den Plan free", () => {
    const plans = files.find(({ path }) => path === "shared/lib/plans.ts")!.text;
    expect(plans).toMatch(/export type PlanKey = "free";/);
    expect(plans).not.toMatch(/\bteam\b/);
  });
});
