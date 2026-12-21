import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// scripts/backup/workflow.yml runs in a private repository with the database's keys. workflows.test.ts doesn't see it, because it doesn't lie under .github/workflows.

const template = readFileSync(join(__dirname, "..", "..", "scripts", "backup", "workflow.yml"), "utf8");
const code = template
  .split("\n")
  .filter((line) => !/^\s*#/.test(line))
  .join("\n");

describe("Vorlage des Sicherungs-Workflows", () => {
  it("pinnt jede Action an einen Commit und nennt die Version dahinter", () => {
    const uses = code.split("\n").filter((line) => /^\s*(?:-\s+)?uses:/.test(line));
    expect(uses.length).toBeGreaterThan(0);
    for (const line of uses) expect(line).toMatch(/uses: [\w./-]+@[0-9a-f]{40} # v\d+/);
  });

  it("darf nur lesen und behält keine Zugangsdaten im Arbeitsordner", () => {
    expect(code.match(/^\s*[\w-]+: write$/gm)).toBeNull();
    expect(code).toMatch(/^permissions:\n {2}contents: read$/m);
    expect(code).toContain("persist-credentials: false");
  });

  it("nimmt die Node-Version aus .nvmrc", () => {
    expect(code).toContain("node-version-file: .nvmrc");
    expect(code).not.toMatch(/node-version:/);
  });

  it("legt nur verschlüsselte Dateien ab, 30 Tage lang", () => {
    expect(code).toContain("path: backup-out/*.ppbak");
    expect(code).toContain("retention-days: 30");
  });
});
