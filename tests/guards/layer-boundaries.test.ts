import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { moduleReferences, parse, resolveModule } from "./parse-source";

// Enforces the layer boundaries from RESTRUCTURE-2026-08-02.md §4.4:
//   app/  ──►  features/  ──►  shared/
//     │           │              ▲
//     │        shell/ ───────────┘
//     └──────►  server/ ─────────┘
// Why a test and not ESLint: `no-restricted-imports` with `patterns` runs over minimatch, and in this repo that is broken. eslint@9
// brings minimatch@3, which expects brace-expansion as a function; the security override in package.json forces brace-expansion@5,
// which exports an object instead. The rule dies with "expand is not a function". Loosening the override to save a lint rule would
// be the wrong trade, so the test carries the boundary. That fits the house anyway: text-contrast.test.ts is a test for the same
// reason and not a note in the style guide.
// Counted is every place that names a module by path (parse-source.ts): imports and re-exports, `import()`, `require`,
// `typeof import(…)` and Vitest's module calls, through `@/…` as through a relative path. A computed path can't be checked and
// therefore trips itself. Inside app/ the files import each other relatively; `@/app/…` stays forbidden everywhere.

const ROOT = process.cwd();
const SRC = join(ROOT, "src");

const FEATURES = ["auth", "chat", "marketing", "projects", "prompts", "settings"];

/** Which layer does a path belong to? Paths are relative to the repo, with "/". */
function layerOf(file: string): string {
  if (file.startsWith("src/app/")) return "app";
  if (file.startsWith("src/features/")) return `features/${file.split("/")[2]}`;
  if (file.startsWith("src/shell/")) return "shell";
  if (file.startsWith("src/server/")) return "server";
  if (file.startsWith("src/shared/")) return "shared";
  return "root";
}

/** Forbidden edges. Returns the reason, or null if allowed. */
function violation(from: string, to: string, viaAlias: boolean): string | null {
  if (to === "app" && from !== "app") return "niemand importiert aus app/ — Routen sind die Spitze, nicht die Basis";
  if (to === "app" && viaAlias) return "innerhalb von app/ relativ importieren, nie über @/app/…";
  if (from === "shared" && to !== "shared" && to !== "root")
    return "shared/ ist die unterste Schicht und kennt niemanden über sich";
  if (from === "server" && (to.startsWith("features/") || to === "shell"))
    return "server/ kennt weder Features noch den App-Rahmen";
  if (from.startsWith("features/") && to === "shell")
    return "Features kennen den App-Rahmen nicht — die Abhängigkeit läuft andersherum";
  if (from.startsWith("features/") && to.startsWith("features/") && from !== to)
    return "kein Feature importiert ein anderes — was zwei brauchen, gehört nach shared/";
  return null;
}

/** A file's violations (path relative to the repo, with "/"); without `text` it is read. */
function layerProblems(file: string, text?: string): string[] {
  const from = layerOf(file);
  return moduleReferences(parse(file, text)).flatMap((ref) => {
    const at = `${file}:${ref.line}`;
    if (ref.specifier === null) return [`${at}\n    → berechneter Pfad (${ref.kind}): lässt sich nicht prüfen, Pfad ausschreiben`];
    const target = resolveModule(file, ref.specifier);
    if (target === null) return [];
    const to = layerOf(`${target}/`);
    const reason = violation(from, to, ref.specifier.startsWith("@/"));
    return reason ? [`${at}\n    → ${ref.specifier}\n    ${from} → ${to}: ${reason}`] : [];
  });
}

function sourceFilesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? sourceFilesIn(full) : /\.(?:[cm]?[jt]s|[jt]sx)$/.test(entry.name) ? [full] : [];
  });
}

describe("Schichtgrenzen", () => {
  it("kein Modul importiert entgegen der erlaubten Richtung", () => {
    const files = sourceFilesIn(SRC).map((file) => relative(ROOT, file).replace(/\\/g, "/"));
    expect(files.length).toBeGreaterThan(0);

    const problems = files.flatMap((file) => layerProblems(file));
    expect(problems, `Verletzte Schichtgrenzen:\n\n${problems.join("\n\n")}`).toEqual([]);
  });

  it("kennt jedes tatsächlich vorhandene Feature", () => {
    // Stands out when a new feature is added and nobody updates the list above: otherwise the test would silently not check it.
    const onDisk = readdirSync(join(SRC, "features"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    expect(onDisk).toEqual([...FEATURES].sort());
  });
});

describe("Schichtgrenzen: der Scanner", () => {
  const flagged = (file: string, text: string) => layerProblems(file, text).length;
  const project = "src/features/projects/lib/a.ts";

  it("sieht einen relativen Pfad über die Grenze, in jeder Schreibweise eines Imports", () => {
    for (const text of [
      `import { y } from "../../chat/lib/y";`,
      `import type { Y } from "../../chat/lib/y";`,
      `export { y } from "../../chat/lib/y";`,
      `export * from "../../chat/lib/y";`,
      `const m = await import("../../chat/lib/y");`,
      `const m = require("../../chat/lib/y");`,
      `type Y = typeof import("../../chat/lib/y");`,
      `vi.mock("../../chat/lib/y");`,
      "const m = await import(`@/features/chat/lib/y`);",
    ]) {
      expect(flagged(project, text), text).toBe(1);
    }
  });

  it("ein berechneter Pfad schlägt an, weil er sich nicht prüfen lässt", () => {
    expect(flagged(project, "const m = await import(`@/features/${name}/lib/y`);")).toBe(1);
    expect(flagged(project, "const m = await import(path);")).toBe(1);
  });

  it("app/ bleibt die Spitze: von aussen gesperrt, innen nur relativ", () => {
    expect(flagged("src/server/a.ts", `import { gate } from "../app/api/chat/gate";`)).toBe(1);
    expect(flagged("src/app/api/chat/route.ts", `import { gate } from "@/app/api/chat/gate";`)).toBe(1);
    expect(flagged("src/app/api/chat/route.ts", `import { gate } from "./gate";`)).toBe(0);
  });

  it("lässt erlaubte Richtungen, Pakete, Kommentare und Zeichenketten durch", () => {
    for (const text of [
      `import { y } from "./y";`,
      `import { cn } from "@/shared/lib/cn";`,
      `import { useState } from "react";`,
      `import { helper } from "@tests/support/helper";`,
      `// import { y } from "@/features/chat/lib/y";`,
      `const hint = "@/features/chat/lib/y";`,
    ]) {
      expect(flagged(project, text), text).toBe(0);
    }
  });
});
