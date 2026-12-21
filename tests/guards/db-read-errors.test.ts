import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { bindingNames, parse, walk } from "./parse-source";

// #202: supabase-js doesn't throw on an error, it delivers `{ data: null, error }`. Whoever takes only `data` (or `count`) from a
// query reads a database outage as "there is nothing": wrong plan, no own key, a new conversation, a project without context, a
// subscription that keeps running after the account is deleted. This guard reports every query `await supabase…` whose result
// yields `data` or `count` without `error` being read: destructured (`const { data } = await supabase…`, also with `let` and as an
// assignment without declaration), directly (`(await supabase…).data`) or under a name (`const x = await supabase…`, also
// `const [x, y] = await Promise.all(…)`), if afterwards in the same function `x.data` or `x.count` is read or `x` is destructured,
// without `x.error` or `orThrow(x`. The parser reads the source text (parse-source.ts): a comment doesn't count, and a check in
// another function doesn't apply to this one.
// Whoever writes a new query reads the error along (`const { data, error }`) or uses `orThrow` from server/supabase/query.ts. An
// exception needs an entry below, with a reason. The list "STILL_OPEN" is the remainder of #202: it may only get shorter (the test
// demands deleting an entry as soon as its place reads the error).

const ROOT = process.cwd();

/**
 * Deliberately best effort: an error counts there as "nothing", and that is the right decision here. The key is file and local
 * name; every place has a name of its own, so an exception doesn't apply to every `data` query of the same file.
 */
const BEST_EFFORT: Record<string, string> = {
  "src/features/chat/lib/attachment-store.ts:signed": "Signierte Bildadressen: ohne sie fehlt nur die Vorschau, die Chat-Seite bleibt",
  "src/server/activation-funnel.ts:recentProfiles": "Auswertung für die Statistik, keine Entscheidung hängt daran",
  "src/shared/i18n/use-change-locale.ts:profile": "Browser: das Speichern der Sprache ist ein Nebeneffekt, der Cookie gilt so oder so",
};

/** Not converted yet (remainder of #202). Delete the entry as soon as the place reads the error. */
const STILL_OPEN: Record<string, string> = {
};

// auth.getUser() and getClaims() are deliberately not included: an error means "not signed in" there, the safe side.
const QUERY = /\.from\(|\.rpc\(|\.storage/;
const READS = new Set(["data", "count"]);

function sourceFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(rel);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [rel] : [];
  });
}

type Key = { key: string; local: string };

const propertyText = (name: ts.PropertyName) =>
  ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name) ? name.text : name.getText();

/** The keys of a pattern `{ a, b: c, ...d }` (declaration or assignment) and their local name. */
function patternKeys(pattern: ts.Node): Key[] {
  if (ts.isObjectBindingPattern(pattern)) {
    return pattern.elements.map((element) => {
      const key = element.dotDotDotToken
        ? "..."
        : element.propertyName
          ? propertyText(element.propertyName)
          : bindingNames(element.name)[0];
      return { key, local: ts.isIdentifier(element.name) ? element.name.text : key };
    });
  }
  if (ts.isObjectLiteralExpression(pattern)) {
    return pattern.properties.map((property) => {
      if (ts.isShorthandPropertyAssignment(property)) return { key: property.name.text, local: property.name.text };
      if (ts.isPropertyAssignment(property)) {
        const key = propertyText(property.name);
        return { key, local: ts.isIdentifier(property.initializer) ? property.initializer.text : key };
      }
      return { key: "...", local: "..." };
    });
  }
  return [];
}

const isPattern = (node: ts.Node) =>
  ts.isObjectBindingPattern(node) || ts.isObjectLiteralExpression(node) || ts.isArrayBindingPattern(node) || ts.isArrayLiteralExpression(node);
const isAssignment = (node: ts.Node): node is ts.BinaryExpression =>
  ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken;

/** The expression with the parentheses, `as`, `satisfies` and `!` around it. */
function outermost(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current.parent) ||
    ts.isAsExpression(current.parent) ||
    ts.isSatisfiesExpression(current.parent) ||
    ts.isNonNullExpression(current.parent) ||
    ts.isTypeAssertionExpression(current.parent)
  ) {
    current = current.parent;
  }
  return current;
}

/** The function a node stands in, or the file. */
function scopeOf(node: ts.Node): ts.Node {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isFunctionLike(parent) || ts.isSourceFile(parent)) return parent;
  }
  return node.getSourceFile();
}

/** Does an inner function bind the name itself (parameter or own declaration)? Then it means another. */
function rebinds(fn: ts.SignatureDeclaration, name: string): boolean {
  if (fn.parameters.some((parameter) => bindingNames(parameter.name).includes(name))) return true;
  let found = false;
  const visit = (node: ts.Node) => {
    if (found || ts.isFunctionLike(node)) return;
    if (ts.isVariableDeclaration(node) && bindingNames(node.name).includes(name)) found = true;
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(fn, visit);
  return found;
}

/** How a result under `name` is used after `after` in its function: does it read `data`/`count`, does it check `error`? */
function usesOf(scope: ts.Node, name: string, after: number): { reads: boolean; checks: boolean } {
  let reads = false;
  let checks = false;
  const readProperty = (property: string) => {
    if (READS.has(property)) reads = true;
    if (property === "error") checks = true;
  };
  const visit = (node: ts.Node): void => {
    if (node !== scope && ts.isFunctionLike(node) && rebinds(node, name)) return;
    if (ts.isIdentifier(node) && node.text === name && node.getStart() >= after) {
      const parent = node.parent;
      if (ts.isPropertyAccessExpression(parent) && parent.expression === node) readProperty(parent.name.text);
      else if (ts.isElementAccessExpression(parent) && parent.expression === node) {
        if (ts.isStringLiteralLike(parent.argumentExpression)) readProperty(parent.argumentExpression.text);
      } else if (ts.isCallExpression(parent) && ts.isIdentifier(parent.expression) && parent.expression.text === "orThrow") {
        if (parent.arguments[0] === node) checks = true;
      } else if ((ts.isVariableDeclaration(parent) && parent.initializer === node) || (isAssignment(parent) && parent.right === node)) {
        // Destructured (`const { data } = x`) or passed on (`const y = x`): without `error` in the pattern a read.
        const target = ts.isVariableDeclaration(parent) ? parent.name : parent.left;
        const keys = isPattern(target) ? patternKeys(target) : [];
        if (keys.some((k) => k.key === "error")) checks = true;
        else reads = true;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(scope);
  return { reads, checks };
}

/** Every query of the file whose result yields `data` or `count` but not `error`: their local names. */
function unreadErrors(text: string, file = "snippet.ts"): string[] {
  const found: string[] = [];
  const source = parse(file, text);

  const checkName = (name: string, query: ts.AwaitExpression) => {
    const { reads, checks } = usesOf(scopeOf(query), name, query.end);
    if (reads && !checks) found.push(name);
  };
  const checkKeys = (pattern: ts.Node) => {
    const keys = patternKeys(pattern);
    const read = keys.find((k) => READS.has(k.key));
    if (read && !keys.some((k) => k.key === "error")) found.push(read.local);
  };
  const checkTarget = (target: ts.Node, query: ts.AwaitExpression) => {
    if (ts.isIdentifier(target)) return checkName(target.text, query);
    if (ts.isObjectBindingPattern(target) || ts.isObjectLiteralExpression(target)) return checkKeys(target);
    if (ts.isArrayBindingPattern(target) || ts.isArrayLiteralExpression(target)) {
      for (const element of target.elements) {
        const inner = ts.isBindingElement(element) ? element.name : element;
        if (ts.isIdentifier(inner)) checkName(inner.text, query);
        else if (ts.isObjectBindingPattern(inner) || ts.isObjectLiteralExpression(inner)) checkKeys(inner);
      }
    }
  };

  walk(source, (node) => {
    if (!ts.isAwaitExpression(node) || !QUERY.test(node.expression.getText(source))) return;
    const whole = outermost(node);
    const parent = whole.parent;
    if (ts.isVariableDeclaration(parent) && parent.initializer === whole) checkTarget(parent.name, node);
    else if (isAssignment(parent) && parent.right === whole) checkTarget(parent.left, node);
    else if (ts.isPropertyAccessExpression(parent) && parent.expression === whole && READS.has(parent.name.text)) {
      found.push(parent.name.text);
    }
  });
  return found;
}

const files = sourceFiles("src").map((file) => ({
  path: file.replaceAll("\\", "/"),
  text: readFileSync(join(ROOT, file), "utf8"),
}));

const unread = files.flatMap((f) => unreadErrors(f.text, f.path).map((name) => `${f.path}:${name}`));
const known = new Set([...Object.keys(BEST_EFFORT), ...Object.keys(STILL_OPEN)]);
const isKnown = (key: string) => known.has(key);

describe("Datenbankfehler werden nicht als 'kein Treffer' gelesen", () => {
  it("jede Abfrage liest den Fehler mit, außer den benannten Ausnahmen", () => {
    const fresh = unread.filter((key) => !isKnown(key));
    expect(fresh, "neue Abfrage ohne `error`: Fehler mitlesen oder orThrow nehmen").toEqual([]);
  });

  it("die Ausnahmelisten enthalten nur Stellen, die es noch gibt (gelesene Stellen gehören gelöscht)", () => {
    const stale = [...known].filter((key) => !unread.includes(key));
    expect(stale).toEqual([]);
  });

  it("der Scanner erkennt eine ungelesene und lässt eine gelesene Abfrage durch", () => {
    expect(unreadErrors("const { data } = await supabase.from('x').select();")).toEqual(["data"]);
    expect(unreadErrors("const { data: profile } = await supabase\n  .from('x')\n  .select();")).toEqual(["profile"]);
    expect(unreadErrors("const { count } = await supabase.from('x').select();")).toEqual(["count"]);
    expect(unreadErrors("const [{ data: a }, { count }] = await Promise.all([supabase.from('x')]);")).toEqual([
      "a",
      "count",
    ]);
    expect(unreadErrors("const { data, error } = await supabase.from('x').select();")).toEqual([]);
    expect(unreadErrors("const { data: a, error: b } = await supabase.from('x').select();")).toEqual([]);
    expect(unreadErrors("const { data: { user } } = await supabase.auth.getUser();")).toEqual([]);
    expect(unreadErrors("const { data: { x } } = await supabase.from('a').select();")).toEqual(["data"]);
    expect(unreadErrors("const { data } = await somethingElse();")).toEqual([]);
    // Result under a name.
    expect(unreadErrors("const res = await supabase.from('x').select();\nreturn res.data;")).toEqual(["res"]);
    expect(unreadErrors("const res = await supabase.from('x').select();\nconst { data } = res;")).toEqual(["res"]);
    expect(unreadErrors("const res = await supabase.from('x').select();\nif (res.error) throw 1;\nreturn res.data;")).toEqual([]);
    expect(unreadErrors("const res = await supabase.from('x').select();\nreturn orThrow(res, 'x').data;")).toEqual([]);
    expect(
      unreadErrors("const [a, b] = await Promise.all([supabase.from('x'), supabase.from('y')]);\nf(a.data, b.count, b.error);")
    ).toEqual(["a"]);
    expect(unreadErrors("const res = await fetch('/x');\nreturn res.data;")).toEqual([]);
    expect(unreadErrors("// const { data } = await supabase.from('x').select();")).toEqual([]);
  });

  it("der Scanner sieht auch `let`, Zuweisungen ohne Deklaration und den Zugriff ohne Namen", () => {
    expect(unreadErrors("let { data } = await supabase.from('x').select();")).toEqual(["data"]);
    expect(unreadErrors("let res = await supabase.from('x').select();\nreturn res.data;")).toEqual(["res"]);
    expect(unreadErrors("let data;\n({ data } = await supabase.from('x').select());")).toEqual(["data"]);
    expect(unreadErrors("let res;\nres = await supabase.from('x').select();\nf(res.data);")).toEqual(["res"]);
    expect(unreadErrors("let a;\n[a] = await Promise.all([supabase.from('x')]);\nf(a.count);")).toEqual(["a"]);
    expect(unreadErrors("const rows = (await supabase.from('x').select()).data;")).toEqual(["data"]);
    expect(unreadErrors("const res = (await supabase.from('x').select()) as Result;\nreturn res.data;")).toEqual(["res"]);
    expect(unreadErrors("let res;\nres = await supabase.from('x').select();\nif (res.error) throw 1;\nf(res.data);")).toEqual([]);
  });

  it("der Scanner rechnet eine Fehlerprüfung nur der Funktion zu, in der sie steht", () => {
    const twoFunctions = [
      "async function a() {",
      "  const res = await supabase.from('x').select();",
      "  return res.data;",
      "}",
      "async function b() {",
      "  const res = await supabase.from('y').select();",
      "  if (res.error) throw new Error('y');",
      "  return res.data;",
      "}",
    ].join("\n");
    expect(unreadErrors(twoFunctions)).toEqual(["res"]);
    // A callback in the same function means the same result, one with its own `res` another.
    const callback = "async function a() {\n  const res = await supabase.from('x').select();\n  if (res.error) throw 1;\n  return list.map(() => res.data);\n}";
    expect(unreadErrors(callback)).toEqual([]);
    const shadowed = "async function a() {\n  const res = await supabase.from('x').select();\n  list.forEach((res) => res.error);\n  return res.data;\n}";
    expect(unreadErrors(shadowed)).toEqual(["res"]);
  });
});
