import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parse, walk } from "./parse-source";
import {
  E2E_ORIGIN,
  E2E_PROD_ORIGIN,
  NOT_IN_TEMPLATE,
  prodServerEnv,
  serverEnv,
  templateVariables,
} from "../../e2e/support/env";
import { RESEND_KEY } from "../../e2e/support/fakes.cjs";

// The environment of the browser tests (e2e/support/env.ts) is complete and explicit: Next additionally loads `.env.local`, and
// only a set value, also an empty one, beats the file. Every variable from .env.example therefore stands in the environment, empty
// except for the few named here. A new variable is thus off by itself; one that the code reads and nobody writes into the template is reported by the last test.

const ROOT = process.cwd();
const template = readFileSync(join(ROOT, ".env.example"), "utf8");
const declared = templateVariables(template);
const LOCAL = "http://127.0.0.1:54321";

beforeAll(() => {
  vi.stubEnv("E2E_SUPABASE_URL", LOCAL);
  vi.stubEnv("E2E_SUPABASE_ANON_KEY", "anon");
  vi.stubEnv("E2E_SUPABASE_SERVICE_ROLE_KEY", "service");
});
afterAll(() => vi.unstubAllEnvs());

/** The variables from template and additional list that carry a value. */
function setValues(env: Record<string, string>) {
  return Object.fromEntries([...declared, ...NOT_IN_TEMPLATE].filter((name) => env[name] !== "").map((name) => [name, env[name]]));
}

describe("templateVariables", () => {
  it("nennt gesetzte und auskommentierte Variablen, jede einmal, und keine Wörter aus dem Text", () => {
    const sample = [
      "# Ein Satz mit LLM_BASE_URL unten, und GITHUB_TOKEN erwähnt.",
      "A_KEY=wert",
      "# B_KEY=beispiel",
      "#   C_KEY=http://host.docker.internal:11434/v1",
      "# C_KEY=http://localhost:11434/v1",
      "D_KEY=",
      "#   - E_KEY= ist eine Liste, keine Zuweisung",
      "klein=nein",
    ].join("\n");
    expect(templateVariables(sample)).toEqual(["A_KEY", "B_KEY", "C_KEY", "D_KEY"]);
  });

  it("findet die Variablen der echten Vorlage, auch die nur auskommentierten", () => {
    expect(declared.length).toBeGreaterThan(30);
    expect(declared).toEqual(
      expect.arrayContaining(["ZAI_API_KEY", "LLM_BASE_URL", "LLM_MODEL", "LLM_API_KEY", "SELF_HOSTED", "RESEND_API_KEY"])
    );
  });
});

describe("Umgebung des Dev-Servers der Tests", () => {
  it("setzt jede Variable der Vorlage, leer bis auf die genannten", () => {
    const env = serverEnv();
    for (const name of [...declared, ...NOT_IN_TEMPLATE]) expect(Object.hasOwn(env, name), name).toBe(true);
    expect(setValues(env)).toEqual({
      NEXT_PUBLIC_SUPABASE_URL: LOCAL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
      NEXT_PUBLIC_APP_URL: E2E_ORIGIN,
      TRUSTED_PROXY_HOPS: "1",
      API_KEY_ENCRYPTION_SECRET: expect.stringMatching(/^.{32,}$/),
      // The value that only Resend's stand-in accepts (support/fakes.cjs).
      RESEND_API_KEY: RESEND_KEY,
    });
  });

  // The OpenAI SDK reads these itself: if they stood in the shell or in .env.local, the key test would go to a different host than the stand-in, or with a different key.
  it.each(["OPENAI_BASE_URL", "OPENAI_CUSTOM_HEADERS"])("leert %s, auch wenn die Shell einen Wert trägt", (name) => {
    vi.stubEnv(name, "http://fremd.example/v1");
    expect(serverEnv()[name]).toBe("");
  });

  it("lädt die Stellvertreter in den Server und lässt vorhandene Node-Optionen stehen", () => {
    vi.stubEnv("NODE_OPTIONS", "--max-old-space-size=4096");
    const options = serverEnv().NODE_OPTIONS;
    expect(options).toMatch(/^--max-old-space-size=4096 --require .*e2e\/support\/outbound-fakes\.cjs"?$/);
    expect(serverEnv().E2E_OUTBOUND_LOG).toMatch(/pp-e2e-outbound-.+\.jsonl$/);
  });
});

describe("Umgebung des Produktions-Servers der Tests", () => {
  it("setzt jede Variable der Vorlage, leer bis auf die genannten, ohne Stellvertreter und Versand", () => {
    const env = prodServerEnv();
    expect(setValues(env)).toEqual({
      NEXT_PUBLIC_SUPABASE_URL: LOCAL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
      NEXT_PUBLIC_APP_URL: E2E_PROD_ORIGIN,
      TRUSTED_PROXY_HOPS: "1",
      API_KEY_ENCRYPTION_SECRET: expect.stringMatching(/^.{32,}$/),
      UPSTASH_REDIS_REST_URL: "https://placeholder.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "placeholder-token-for-e2e-only",
      ALLOW_INSECURE_APP_URL: "1",
    });
    expect(env.NODE_OPTIONS).toBeUndefined();
  });
});

/** The functions that read a variable by name from the environment. */
const ENV_HELPERS = new Set(["optionalEnv", "msFromEnv"]);
const ENV_NAME = /^[A-Z][A-Z0-9_]*$/;

/**
 * The names a file reads from the environment: `process.env.X`, `process.env["X"]`, `const { X } = process.env`, `env.X` on a
 * passed environment (such as `isSelfHosted(env)`) and the helpers above. The parser sees no comments and strings.
 */
function envReads(file: string, text?: string): string[] {
  const names: string[] = [];
  const isEnvObject = (node: ts.Expression) =>
    (ts.isIdentifier(node) && node.text === "env") ||
    (ts.isPropertyAccessExpression(node) && node.getText() === "process.env");
  walk(parse(file, text), (node) => {
    if (ts.isPropertyAccessExpression(node) && isEnvObject(node.expression)) names.push(node.name.text);
    if (ts.isElementAccessExpression(node) && isEnvObject(node.expression) && ts.isStringLiteralLike(node.argumentExpression)) {
      names.push(node.argumentExpression.text);
    }
    if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer && isEnvObject(node.initializer)) {
      for (const element of node.name.elements) {
        // The rest (`...rest`) names no variable.
        const key = element.dotDotDotToken ? null : (element.propertyName ?? element.name);
        if (key && (ts.isIdentifier(key) || ts.isStringLiteralLike(key))) names.push(key.text);
      }
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && ENV_HELPERS.has(node.expression.text)) {
      const [first] = node.arguments;
      if (first && ts.isStringLiteralLike(first)) names.push(first.text);
    }
  });
  return names.filter((name) => ENV_NAME.test(name));
}

describe("Variablen, die der Code liest", () => {
  /** Set by Node, Next or the test run itself: no value from a .env.local changes a test with it. */
  const PLATFORM = ["NODE_ENV", "NEXT_RUNTIME", "PP_E2E", "WATCHPACK_POLLING"];

  function sources(dir: string): string[] {
    return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return sources(path);
      return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
    });
  }
  const read = new Map<string, string>();
  for (const file of [...sources("src"), "next.config.ts"]) {
    for (const name of envReads(file)) read.set(name, file);
  }

  it("findet jede Schreibweise eines Lesezugriffs, nichts aus Kommentaren und Texten", () => {
    const sample = [
      "// process.env.NUR_KOMMENTAR",
      'const text = "process.env.NUR_TEXT";',
      "const a = process.env.DIREKT ?? process.env['GEKLAMMERT'];",
      'const b = optionalEnv("UEBER_HELFER") ?? msFromEnv("UEBER_ZEIT", 5);',
      "const c = (env: Record<string, string>) => env.UEBERGEBEN;",
      "const d = other.NICHT_UMGEBUNG;",
      "const { ZERLEGT, UMBENANNT: neu, ...rest } = process.env;",
      "const { NICHT_DAHER } = other;",
    ].join("\n");
    expect(envReads("src/x.ts", sample)).toEqual([
      "DIREKT",
      "GEKLAMMERT",
      "UEBER_HELFER",
      "UEBER_ZEIT",
      "UEBERGEBEN",
      "ZERLEGT",
      "UMBENANNT",
    ]);
  });

  it("findet die Lesezugriffe des Codes", () => {
    expect([...read.keys()]).toEqual(expect.arrayContaining(["ZAI_API_KEY", "LLM_BASE_URL", "FREE_TRIAL_DAILY_CALLS"]));
  });

  it("jede steht in .env.example, in NOT_IN_TEMPLATE oder gehört zur Plattform", () => {
    const known = new Set([...declared, ...NOT_IN_TEMPLATE, ...PLATFORM]);
    const unknown = [...read].filter(([name]) => !known.has(name)).map(([name, file]) => `${name} (${file})`);
    expect(
      unknown,
      "Neue Umgebungsvariable: in .env.example eintragen, dann ist sie in den Browser-Tests von selbst leer:\n  " +
        unknown.join("\n  ")
    ).toEqual([]);
  });

  it("NOT_IN_TEMPLATE nennt nur, was in der Vorlage fehlt und gelesen wird", () => {
    for (const name of NOT_IN_TEMPLATE) {
      expect(declared, `${name} steht jetzt in .env.example: aus NOT_IN_TEMPLATE nehmen`).not.toContain(name);
      expect([...read.keys()], name).toContain(name);
    }
  });
});
