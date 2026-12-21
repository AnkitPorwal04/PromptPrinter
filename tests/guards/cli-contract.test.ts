import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { CHAT_SYSTEM_PROMPT } from "@/server/system-prompt";
import { FINN_SYSTEM_PROMPT } from "../../cli/src/finn-prompt.mjs";
import { parse, walk } from "./parse-source";

// The program in cli/ goes to npm without the web part and therefore never imports it. It holds a verbatim copy of Finn's rules and
// checksums of the files it builds on (cli/contract/pins.json, plus the source of its copy of skill/pp/scripts/context.mjs). Both
// are checked by every run of npm run test: whoever changes one of these files reads in the same pull request whether cli/ has to
// follow, and then renews the checksums (node cli/scripts/check-contract.mjs --update).
// The program tells the server's rejections apart by their kind (`kind`). Every kind it names must be sent by the server in the
// routes it talks to: a renamed or removed kind would otherwise show only the raw text.

const ROOT = join(__dirname, "..", "..");

/** Where the rejections that arrive at the program come from: the chat, its own routes and the cost chain. */
const SERVER_SOURCES = ["src/app/api/chat", "src/app/api/cli", "src/server/model-call.ts"];

/** Here stand helpers that set a kind themselves. It counts only if one of the sources above calls the helper. */
const HELPERS = "src/server/http/api-problem.ts";

function sources(path: string, pattern: RegExp): string[] {
  if (pattern.test(path)) return [path];
  return readdirSync(join(ROOT, path), { withFileTypes: true }).flatMap((entry) => {
    const child = `${path}/${entry.name}`;
    if (entry.isDirectory()) return sources(child, pattern);
    return pattern.test(child) && !/\.test\.[a-z]+$/.test(child) ? [child] : [];
  });
}

/** The kinds the program asks for: every comparison `err.kind === "…"` or `!==` in cli/src. */
function kindsOfProgram(): string[] {
  const found: string[] = [];
  for (const file of sources("cli/src", /\.mjs$/)) {
    walk(parse(file), (node) => {
      if (!ts.isBinaryExpression(node) || !ts.isStringLiteral(node.right)) return;
      const { kind } = node.operatorToken;
      if (kind !== ts.SyntaxKind.EqualsEqualsEqualsToken && kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken) return;
      if (ts.isPropertyAccessExpression(node.left) && node.left.getText() === "err.kind") found.push(node.right.text);
    });
  }
  return [...new Set(found)].sort();
}

/** `kind` in the third argument of every `problem(…)` below `root`. */
function kindsWritten(root: ts.Node): string[] {
  const found: string[] = [];
  walk(root, (node) => {
    if (!ts.isCallExpression(node) || node.expression.getText() !== "problem") return;
    const extra = node.arguments[2];
    if (!extra || !ts.isObjectLiteralExpression(extra)) return;
    for (const property of extra.properties) {
      if (ts.isPropertyAssignment(property) && property.name.getText() === "kind" && ts.isStringLiteral(property.initializer)) {
        found.push(property.initializer.text);
      }
    }
  });
  return found;
}

/** Per function in HELPERS the kinds it sends itself, read from its source text. */
function kindsOfHelpers(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  walk(parse(HELPERS), (node) => {
    if (!ts.isFunctionDeclaration(node) || !node.name) return;
    const kinds = kindsWritten(node);
    if (kinds.length > 0) found.set(node.name.text, kinds);
  });
  return found;
}

/** The kinds the server sends in these files: written itself or through the call of a helper. */
function kindsOfServer(files = SERVER_SOURCES.flatMap((path) => sources(path, /\.ts$/))): Set<string> {
  const helpers = kindsOfHelpers();
  const found = new Set<string>();
  for (const file of files) {
    const root = parse(file);
    for (const kind of kindsWritten(root)) found.add(kind);
    walk(root, (node) => {
      if (!ts.isCallExpression(node)) return;
      for (const kind of helpers.get(node.expression.getText()) ?? []) found.add(kind);
    });
  }
  return found;
}

describe("Vertrag mit cli/", () => {
  it("jede Fehlerart, die das Programm unterscheidet, sendet der Server", () => {
    const program = kindsOfProgram();
    // The search itself: if it saw nothing any more, the barrier would be silently green.
    expect(program).toEqual(expect.arrayContaining(["byokRequired", "consentRequired", "slow_down"]));
    const server = kindsOfServer();
    expect(
      program.filter((kind) => !server.has(kind)),
      "Diese Fehlerarten fragt cli/ ab, aber keine Route, mit der es spricht, sendet sie. Entfernt oder umbenannt: " +
        "Zweig und Text in cli/ nachziehen."
    ).toEqual([]);
  });


  it("zählt die Art eines Helfers nur dort, wo er gerufen wird", () => {
    const kinds = kindsOfHelpers().get("rateLimitedProblem") ?? [];
    expect(kinds, `rateLimitedProblem in ${HELPERS} setzt keine Art mehr, die sich ablesen lässt.`).not.toEqual([]);

    expect([...kindsOfServer(["src/server/model-call.ts"])]).toEqual(expect.arrayContaining(kinds));
    const elsewhere = kindsOfServer(["src/app/api/chat/turn.ts"]);
    expect(kinds.filter((kind) => elsewhere.has(kind))).toEqual([]);
  });

  it("Finns Regeln ohne Konto sind Zeichen für Zeichen die des Servers", () => {
    expect(FINN_SYSTEM_PROMPT).toBe(CHAT_SYSTEM_PROMPT);
  });

  it("die Dateien, auf denen das Programm aufbaut, stimmen mit den Prüfsummen überein", () => {
    const run = spawnSync(process.execPath, [join(ROOT, "cli", "scripts", "check-contract.mjs")], { encoding: "utf8" });
    expect(run.status, run.stderr).toBe(0);
  });
});
