import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { parse } from "./parse-source";

// Pins the server/client boundary from RESTRUCTURE-2026-08-02.md §3.1.
// The folder name src/server/ is a declaration of intent, `import "server-only"` is the enforcement: only the marker turns a
// mistake into a build error, transitively across the whole import chain. A new file that lies in the folder but forgets the
// marker looks correct in review and is unprotected anyway; exactly for that this test exists.
// Counted is only the statement itself, read with the parser (parse-source.ts): `import "server-only";` without a name. A
// commented-out import or one in a string protects nothing, and an import with a name that nobody uses is removed by the compiler.
// Deliberately NOT checked: that code the browser reaches avoids the marker. The build itself does that, loudly and at once.
const ROOT = process.cwd();
const SERVER_ROOT = join(ROOT, "src/server");

function tsFilesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return tsFilesIn(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/** Does `import "server-only";` stand as a statement in the file (path relative to the repo)? */
function hasMarker(file: string, text?: string): boolean {
  return parse(file, text).statements.some(
    (statement) =>
      ts.isImportDeclaration(statement) &&
      !statement.importClause &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === "server-only"
  );
}

describe("src/server/ Grenze", () => {
  it('jedes Modul trägt import "server-only"', () => {
    const files = tsFilesIn(SERVER_ROOT).map((file) => relative(ROOT, file).replace(/\\/g, "/"));
    expect(files.length).toBeGreaterThan(0);

    const unguarded = files.filter((file) => !hasMarker(file));

    expect(
      unguarded,
      `Diese Module liegen in src/server/, tragen aber keinen server-only-Marker. ` +
        `Ohne ihn hält sie nichts davon ab, in ein Client-Bundle zu wandern:\n  ` +
        unguarded.join("\n  ")
    ).toEqual([]);
  });

  it("zählt nur die Anweisung, keinen Kommentar, keine Zeichenkette und keinen Import mit Namen", () => {
    expect(hasMarker("src/server/a.ts", `import "server-only";\n\nexport const a = 1;`)).toBe(true);
    expect(hasMarker("src/server/a.ts", `import 'server-only'`)).toBe(true);
    for (const text of [
      `// import "server-only";`,
      `/* import "server-only"; */`,
      `const marker = 'import "server-only"';`,
      `import marker from "server-only";`,
      `export const a = 1;`,
    ]) {
      expect(hasMarker("src/server/a.ts", text), text).toBe(false);
    }
  });
});
