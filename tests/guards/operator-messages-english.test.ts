import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { GERMAN_WORD } from "./german-words";

// Whoever runs their own installation reads these messages first: the start check and the scripts of an operator speak English
// (docs/SETUP.md, "Start problems"). Every string of the files is read, so a new message is covered without a case of its own.

const FILES = [
  "src/server/env.ts",
  "scripts/check-env.mjs",
  "scripts/rotate-byok-secret.mjs",
  "scripts/reconcile-project-files-storage.mjs",
];

/** The text of every string and template literal, with its line. Comments are not part of it. */
function literals(file: string, source: string): { line: number; text: string }[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const out: { line: number; text: string }[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      out.push({ line: tree.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: node.text });
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return out;
}

const german = (file: string, source: string) =>
  literals(file, source)
    .filter(({ text }) => GERMAN_WORD.test(text))
    .map(({ line, text }) => `${file}:${line}: ${text}`);

describe("Messages of the start check and the operator scripts", () => {
  it("finds German in every kind of string and leaves comments alone", () => {
    expect(german("a.ts", 'warn("Der Start wird abgebrochen.");')).toHaveLength(1);
    expect(german("a.ts", "warn(`${n} erforderliche Variable(n) nicht gesetzt: ${list}`);")).toHaveLength(1);
    expect(german("a.ts", "warn(`${n} variables ${list} nicht ${x} gesetzt`);")).toHaveLength(1);
    expect(german("a.mjs", "// Der Start\nwarn('The start is aborted.');")).toHaveLength(0);
  });

  it.each(FILES)("%s speaks English", (file) => {
    const source = readFileSync(join(process.cwd(), file), "utf8");
    expect(literals(file, source).length).toBeGreaterThan(10);
    expect(german(file, source)).toEqual([]);
  });

  it("are quoted in the table \"Start problems\" as they are printed", () => {
    const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8");
    const section = read("docs/SETUP.md").split(/^### /m).find((part) => part.startsWith("Start problems"));
    const quoted = (section ?? "")
      .split(/\r?\n/)
      .filter((line) => line.startsWith("| `"))
      .flatMap((line) => [...line.split(" | ")[0].matchAll(/`([^`]+)`/g)].map((match) => match[1]));
    expect(quoted.length).toBeGreaterThan(10);
    // Neighbouring strings are joined, a message is often split over several lines.
    const printed = ["src/server/env.ts", "scripts/check-env.mjs"]
      .map((file) => literals(file, read(file)).map(({ text }) => text).join(""))
      .join("\n");
    expect(quoted.filter((text) => !printed.includes(text))).toEqual([]);
  });
});
