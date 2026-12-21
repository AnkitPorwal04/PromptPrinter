import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { lineOf, moduleReferences, parse, resolveModule, walk } from "./parse-source";

// Test code doesn't belong in the production tree: test helpers lie under tests/ (alias @tests, vitest.config.ts), and no file
// under src/ fetches anything from there. Test files under src/ may, but only from tests/support/: the TypeScript step of `next
// build` reads them too, and into the Docker image only this folder comes from tests/ (.dockerignore). Any other import breaks
// only the image build, which not every PR runs.
// Where a module lets a test reset, write or read its state, the export is called `__…ForTests`. Cost brakes hang behind it (free
// allowance, the failover's circuit breaker). The name alone stops nobody from calling it, so outside test files it may stand
// only at its declaration: no import, no re-export, no access through a module object, not even in the module itself.
// Read with the parser (parse-source.ts): comments don't count.
const ROOT = process.cwd();
const TEST_ONLY_NAME = /^__\w+ForTests$/;
const TEST_FILE = /\.test\.tsx?$/;

/** The lines where the file uses a `__…ForTests` name instead of declaring it. */
function testOnlyUses(file: string, text?: string): number[] {
  const lines: number[] = [];
  walk(parse(file, text), (node) => {
    if (!(ts.isIdentifier(node) || ts.isStringLiteralLike(node)) || !TEST_ONLY_NAME.test(node.text)) return;
    const { parent } = node;
    const declares = (ts.isFunctionDeclaration(parent) || ts.isVariableDeclaration(parent)) && parent.name === node;
    if (!declares) lines.push(lineOf(node));
  });
  return lines;
}

/** The lines where the file names a module under tests/. */
function testTreeImports(file: string, text?: string): number[] {
  return moduleReferences(parse(file, text))
    .filter((ref) => ref.specifier !== null && /^tests(?:\/|$)/.test(resolveModule(file, ref.specifier) ?? ""))
    .map((ref) => ref.line);
}

/** The lines where the file names a module under tests/ that doesn't lie under tests/support/. */
function testImportsOutsideSupport(file: string, text?: string): number[] {
  return moduleReferences(parse(file, text))
    .filter((ref) => {
      const target = ref.specifier === null ? "" : (resolveModule(file, ref.specifier) ?? "");
      return /^tests(?:\/|$)/.test(target) && !/^tests\/support(?:\/|$)/.test(target);
    })
    .map((ref) => ref.line);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(?:ts|tsx|mts|js|jsx|mjs)$/.test(entry.name) ? [full] : [];
  });
}

const allFiles = sourceFiles(join(ROOT, "src")).map((file) => relative(ROOT, file).replace(/\\/g, "/"));
const productionFiles = allFiles.filter((file) => !TEST_FILE.test(file));
const testFiles = allFiles.filter((file) => TEST_FILE.test(file));

const offenders = (find: (file: string) => number[], files = productionFiles) =>
  files.flatMap((file) => find(file).map((line) => `${file}:${line}`));

describe("Testcode im Produktivbaum", () => {
  it("außerhalb von Testdateien benutzt niemand einen __…ForTests-Namen", () => {
    expect(productionFiles.length).toBeGreaterThan(300);

    const found = offenders(testOnlyUses);

    expect(
      found,
      `Diese Stellen benutzen einen Export, der nur für Tests da ist. Er setzt Zustand zurück oder liest ihn, ` +
        `am Ablauf vorbei; Produktivcode braucht einen eigenen Weg:\n  ${found.join("\n  ")}`
    ).toEqual([]);
  });

  it("keine Datei unter src/ holt etwas aus tests/", () => {
    const found = offenders(testTreeImports);

    expect(found, `Diese Stellen holen Testcode in den Produktivbaum:\n  ${found.join("\n  ")}`).toEqual([]);
  });

  it("Testdateien unter src/ holen aus tests/ nur, was in tests/support/ liegt", () => {
    expect(testFiles.length).toBeGreaterThan(200);

    const found = offenders(testImportsOutsideSupport, testFiles);

    expect(
      found,
      `Diese Testdateien holen etwas aus tests/, das nicht ins Docker-Image kommt: der Image-Build scheitert beim ` +
        `Typecheck. Der Helfer gehört nach tests/support/, eine Suche über den Quellbaum nach tests/guards/:\n  ${found.join("\n  ")}`
    ).toEqual([]);
  });

  it("der erlaubte Ordner ist der, den .dockerignore aus tests/ mitnimmt", () => {
    const rules = readFileSync(join(ROOT, ".dockerignore"), "utf8")
      .split(/\r?\n/)
      .filter((line) => /^!?tests(?:\/|$)/.test(line));

    expect(rules).toEqual(["tests/*", "!tests/support"]);
  });

  it("sieht jede Schreibweise eines Zugriffs auf einen __…ForTests-Namen", () => {
    for (const text of [
      `import { __resetXForTests } from "./x";`,
      `import { __resetXForTests as reset } from "./x";`,
      `export { __resetXForTests } from "./x";`,
      `const { __resetXForTests } = await import("./x");`,
      `const reset = (await import("./x")).__resetXForTests;`,
      `import * as x from "./x";\nx.__resetXForTests();`,
      `import * as x from "./x";\nx["__resetXForTests"]();`,
      `export function __resetXForTests() {}\n__resetXForTests();`,
    ]) {
      expect(testOnlyUses("src/server/a.ts", text), text).toHaveLength(1);
    }
  });

  it("lässt die Deklaration, Kommentare und andere Namen durch", () => {
    for (const text of [
      `export function __resetXForTests(): void {}`,
      `export async function __resetXForTests() {}`,
      `export const __resetXForTests = () => {};`,
      `// __resetXForTests() setzt den Zustand zurück.`,
      `/** Siehe {@link __resetXForTests}. */\nexport const a = 1;`,
      `export function resetForTestsLater() {}\nresetForTestsLater();`,
    ]) {
      expect(testOnlyUses("src/server/a.ts", text), text).toEqual([]);
    }
  });

  it("sieht einen Import aus tests/, über den Alias wie über einen relativen Pfad", () => {
    for (const text of [
      `import { counterRedisDouble } from "@tests/support/redis-double";`,
      `import { counterRedisDouble } from "../../tests/support/redis-double";`,
      `const m = await import("@tests/support/redis-double");`,
      `import type { X } from "@tests/support/x";`,
    ]) {
      expect(testTreeImports("src/server/a.ts", text), text).toHaveLength(1);
    }
    for (const text of [`import { a } from "./tests";`, `import { b } from "@/shared/lib/tests/b";`]) {
      expect(testTreeImports("src/server/a.ts", text), text).toEqual([]);
    }
  });

  it("sieht in einer Testdatei jeden Weg an tests/support/ vorbei, über den Alias wie über einen relativen Pfad", () => {
    for (const text of [
      `import { parse } from "@tests/guards/parse-source";`,
      `import { parse } from "../../tests/guards/parse-source";`,
      `import type { X } from "@tests/guards/x";`,
      `const m = await import("@tests/scripts/x");`,
      `vi.mock("@tests/guards/x");`,
      `type X = typeof import("@tests/guards/x");`,
      `import { a } from "@tests/support/../guards/x";`,
      `import { a } from "@tests/support-alt/x";`,
      `import { a } from "../../tests/x";`,
    ]) {
      expect(testImportsOutsideSupport("src/server/a.test.ts", text), text).toHaveLength(1);
    }
    for (const text of [
      `import { counterRedisDouble } from "@tests/support/redis-double";`,
      `import { counterRedisDouble } from "../../tests/support/redis-double";`,
      `const m = await import("@tests/support/redis-double");`,
      `import { a } from "./tests";`,
      `import { b } from "@/shared/lib/tests/b";`,
    ]) {
      expect(testImportsOutsideSupport("src/server/a.test.ts", text), text).toEqual([]);
    }
  });
});
