import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import ts from "typescript";

// The common part of the barriers that read source text: TypeScript's parser instead of regular expressions. It sees every
// spelling of an import (static, re-export, `import()`, `require`, `typeof import(…)` and Vitest's module calls), resolves
// relative paths and counts nothing that stands in a comment or a string.

const ROOT = process.cwd();

/** Reads a file (path relative to the repo, with "/") or takes the passed text, and parses it. */
export function parse(file: string, text = readFileSync(join(ROOT, file), "utf8")): ts.SourceFile {
  const kind = file.endsWith(".tsx")
    ? ts.ScriptKind.TSX
    : /\.[cm]?ts$/.test(file)
      ? ts.ScriptKind.TS
      : file.endsWith(".jsx")
        ? ts.ScriptKind.JSX
        : ts.ScriptKind.JS;
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
}

/** Every node of the tree, in source order. */
export function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

export function lineOf(node: ts.Node): number {
  const source = node.getSourceFile();
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

/** The names a declaration binds, also from `{ a, b: [c] }`. */
export function bindingNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) => (ts.isBindingElement(element) ? bindingNames(element.name) : []));
}

export type ModuleReference = {
  /** The path as it stands; `null` if it is computed (`import(name)`, a template with a placeholder). */
  specifier: string | null;
  kind: "import" | "export" | "import()" | "require" | "type" | "vi";
  /** Dropped when compiling: `import type`, `export type`, `typeof import(…)`. */
  typeOnly: boolean;
  /** What the import fetches as a value: the name in the source (`a` for `{ a as b }`), "default" or "*". */
  values: string[];
  line: number;
};

/** Vitest's calls that name a module by path. */
const VITEST_MODULE_CALLS = new Set(["mock", "doMock", "unmock", "doUnmock", "importActual", "importMock"]);

const pathOf = (node: ts.Node | undefined) => (node && ts.isStringLiteralLike(node) ? node.text : null);
const isImportCall = (node: ts.Node) => ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword;
const nameOf = (spec: ts.ImportSpecifier | ts.ExportSpecifier) => (spec.propertyName ?? spec.name).text;

function importValues(clause: ts.ImportClause | undefined): string[] {
  if (!clause || clause.isTypeOnly) return [];
  const values = clause.name ? ["default"] : [];
  const bindings = clause.namedBindings;
  if (bindings && ts.isNamespaceImport(bindings)) values.push("*");
  if (bindings && ts.isNamedImports(bindings)) values.push(...bindings.elements.filter((e) => !e.isTypeOnly).map(nameOf));
  return values;
}

function exportValues(node: ts.ExportDeclaration): string[] {
  if (node.isTypeOnly) return [];
  const clause = node.exportClause;
  if (!clause || ts.isNamespaceExport(clause)) return ["*"];
  return clause.elements.filter((e) => !e.isTypeOnly).map(nameOf);
}

/** All places of a file that name a module by path. */
export function moduleReferences(source: ts.SourceFile): ModuleReference[] {
  const refs: ModuleReference[] = [];
  const add = (node: ts.Node, path: ts.Node | undefined, kind: ModuleReference["kind"], typeOnly: boolean, values: string[]) =>
    refs.push({ specifier: pathOf(path), kind, typeOnly, values, line: lineOf(node) });

  walk(source, (node) => {
    if (ts.isImportDeclaration(node)) {
      add(node, node.moduleSpecifier, "import", node.importClause?.isTypeOnly ?? false, importValues(node.importClause));
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      add(node, node.moduleSpecifier, "export", node.isTypeOnly, exportValues(node));
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      add(node, node.moduleReference.expression, "require", node.isTypeOnly, node.isTypeOnly ? [] : ["*"]);
    } else if (ts.isImportTypeNode(node)) {
      add(node, ts.isLiteralTypeNode(node.argument) ? node.argument.literal : node.argument, "type", true, []);
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const [first] = node.arguments;
      if (isImportCall(node)) add(node, first, "import()", false, ["*"]);
      else if (ts.isIdentifier(callee) && callee.text === "require" && node.arguments.length === 1) {
        add(node, first, "require", false, ["*"]);
      } else if (
        ts.isPropertyAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        callee.expression.text === "vi" &&
        VITEST_MODULE_CALLS.has(callee.name.text) &&
        first &&
        // `vi.mock(import("…"))`: the inner call already counts as `import()`.
        !isImportCall(first)
      ) {
        add(node, first, "vi", false, []);
      }
    }
  });
  return refs;
}

/**
 * Where a path points: relative to the repo, with "/", without extension and without `/index`. The aliases are those from
 * tsconfig.json (`@/` and `@tests/`); `null` means a package.
 */
export function resolveModule(fromFile: string, specifier: string): string | null {
  let target: string;
  if (specifier.startsWith("@/")) target = `src/${specifier.slice(2)}`;
  else if (specifier.startsWith("@tests/")) target = `tests/${specifier.slice("@tests/".length)}`;
  else if (/^\.\.?(?:\/|$)/.test(specifier)) target = posix.join(posix.dirname(fromFile), specifier);
  else return null;
  return posix.normalize(target).replace(/\.(?:d\.)?[cm]?[jt]sx?$/, "").replace(/\/index$/, "");
}
