import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RESEND_KEY } from "./fakes.cjs";

// How the end-to-end tests get at their environment, and the one lock that keeps them away from production.
// The tests run against the local Supabase stack (supabase start), never against a hosted project. That is no convention but is
// enforced here: a test that creates an account, writes data and deletes it again must not write into the production database by
// accident just because `.env.local` points to it. Preview deployments already share the production database, and exactly that should not be repeated here.

export type LocalSupabase = {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
};

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** Throws if the address isn't the local machine. */
export function assertLocalUrl(raw: string): string {
  let host: string;
  try {
    host = new URL(raw).hostname;
  } catch {
    throw new Error(`E2E: "${raw}" ist keine gültige Adresse.`);
  }
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      `E2E läuft nur gegen den lokalen Supabase-Stack (127.0.0.1 oder localhost), ` +
        `nicht gegen "${host}". Die Tests legen Konten an und löschen sie wieder.`
    );
  }
  return raw;
}

/** `KEY="value"` lines from `supabase status -o env`. */
export function parseStatusEnv(output: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(?:"(.*)"|(.*))$/);
    if (match) result[match[1]] = match[2] ?? match[3] ?? "";
  }
  return result;
}

let cached: LocalSupabase | undefined;

/**
 * Address and keys of the local stack. From E2E_SUPABASE_URL / E2E_SUPABASE_ANON_KEY / E2E_SUPABASE_SERVICE_ROLE_KEY if set (the
 * CI writes them from `supabase status`), otherwise directly from the CLI. The keys are the publicly known demo keys of the local
 * stack and therefore stand not in the repository but are read at runtime: a secret scanner shouldn't have to find them at all.
 */
export function localSupabase(): LocalSupabase {
  if (cached) return cached;

  let { E2E_SUPABASE_URL: url, E2E_SUPABASE_ANON_KEY: anonKey, E2E_SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey } =
    process.env;

  if (!url || !anonKey || !serviceRoleKey) {
    const cli = process.env.E2E_SUPABASE_CLI ?? "supabase";
    let output: string;
    try {
      output = execSync(`${cli} status -o env`, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    } catch (err) {
      throw new Error(
        "E2E: der lokale Supabase-Stack antwortet nicht. Erst `supabase start` ausführen " +
          "(oder E2E_SUPABASE_CLI auf den Aufruf der CLI setzen, z. B. " +
          '"npx --yes supabase@2.119.0"). Siehe docs/SETUP.md, Abschnitt "End-to-end tests". ' +
          `Ursache: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`
      );
    }
    const status = parseStatusEnv(output);
    url ??= status.API_URL;
    anonKey ??= status.ANON_KEY;
    serviceRoleKey ??= status.SERVICE_ROLE_KEY;
  }

  if (!url || !anonKey || !serviceRoleKey) {
    throw new Error("E2E: URL oder Schlüssel des lokalen Supabase-Stacks fehlen.");
  }

  cached = { url: assertLocalUrl(url), anonKey, serviceRoleKey };
  return cached;
}

/**
 * A secret per test run, never in the repository. Playwright loads this file in the main process and in every worker: the first
 * call puts the value into the environment, the workers inherit it, so server and test see the same one.
 */
function runSecret(name: string): string {
  process.env[name] ||= randomBytes(32).toString("base64url");
  return process.env[name];
}

/** Port of the tests' Next server, deliberately not 3000: the own dev server often runs there. */
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100);
export const E2E_ORIGIN = `http://localhost:${E2E_PORT}`;

/** `site_url` from supabase/config.toml: the mail templates build their links from it. */
export function stackSiteUrl(): string {
  const config = readFileSync(join(process.cwd(), "supabase/config.toml"), "utf8");
  const match = config.match(/^site_url = "([^"]+)"/m);
  if (!match) throw new Error("E2E: site_url fehlt in supabase/config.toml.");
  return match[1];
}

/** The variables a template like .env.example names, also the commented-out ones, each once. */
export function templateVariables(template: string): string[] {
  const names = [...template.matchAll(/^[ \t]*(?:#[ \t]*)?([A-Z][A-Z0-9_]*)=/gm)].map((match) => match[1]);
  return [...new Set(names)];
}

/**
 * What must be empty too but isn't in .env.example: `VERCEL`, which `vercel env pull` writes into a `.env.local`.
 * tests/guards/e2e-env.test.ts pins that the code reads nothing else unknown.
 */
export const NOT_IN_TEMPLATE = ["VERCEL"];

/**
 * Read by the OpenAI SDK itself from the environment, not by the app's code, so it stands in no template: another base address
 * would go past the stand-in to this host, own headers could replace the key.
 */
const SDK_OVERRIDES = { OPENAI_BASE_URL: "", OPENAI_CUSTOM_HEADERS: "" };

/**
 * Everything the template names, empty. Next additionally loads `.env.local`, where on a developer machine real credentials and
 * switches can stand; a value SET in the process, also an empty one, beats the file. Read from the template so a new variable
 * isn't forgotten: without an entry below it stays off in the tests.
 */
function blankedTemplate(): Record<string, string> {
  const template = readFileSync(join(process.cwd(), ".env.example"), "utf8");
  return Object.fromEntries([...templateVariables(template), ...NOT_IN_TEMPLATE].map((name) => [name, ""]));
}

/** The log of the stand-ins (support/outbound-fakes.cjs): one line per request to one of the imitated services. One file per test run, main and worker processes see the same one. */
export function outboundLogPath(): string {
  return join(tmpdir(), `pp-e2e-outbound-${runSecret("E2E_RUN_ID")}.jsonl`);
}

/** `--require` in NODE_OPTIONS, behind what is already set. Next passes the options on to its processes. */
function nodeOptionsWithFakes(): string {
  const preload = join(process.cwd(), "e2e/support/outbound-fakes.cjs").replaceAll("\\", "/");
  const flag = preload.includes(" ") ? `--require "${preload}"` : `--require ${preload}`;
  return [process.env.NODE_OPTIONS, flag].filter(Boolean).join(" ");
}

/**
 * The environment of the tests' Next server, complete and explicit.
 * The starting point is every variable from .env.example, empty (blankedTemplate): no server model (chat in stub mode), no own
 * endpoint, no single operation, no Upstash (rate limit in memory), no captcha, no alert webhook, no GitHub token. Only what stands
 * below is set. The server never reaches GitHub, OpenAI and Resend: their requests are answered by the stand-ins
 * (support/fakes.cjs), so RESEND_API_KEY may carry its value. That the empty values take effect is checked by e2e/smoke.spec.ts, the stand-ins by tests/guards/e2e-fakes.test.ts.
 */
export function serverEnv(): Record<string, string> {
  return {
    ...sharedServerEnv(E2E_ORIGIN),
    ...SDK_OVERRIDES,
    NODE_ENV: "development",
    // Switches off Next's dev indicator (next.config.ts): it would lie bottom left above the account menu as soon as it counts a hint.
    PP_E2E: "1",
    RESEND_API_KEY: RESEND_KEY,
    NODE_OPTIONS: nodeOptionsWithFakes(),
    E2E_OUTBOUND_LOG: outboundLogPath(),
  };
}

/** Port and address of the production server (playwright.prod.config.ts), next to the tests' dev server. */
export const E2E_PROD_PORT = Number(process.env.E2E_PROD_PORT ?? 3101);
export const E2E_PROD_ORIGIN = `http://localhost:${E2E_PROD_PORT}`;

/**
 * The production server's environment (`next build` and `next start`), explicitly like `serverEnv()`.
 * NODE_ENV is "production": there the policy without `'unsafe-eval'` applies, env.ts demands its required variables and the stub
 * chat is locked. Upstash gets placeholders as in docker.yml (the start demands them, a call to /api/health only checks that they
 * are there); whoever calls an API route that needs the rate limit would get a 429 in production, so this test signs in through
 * cookies and not through /api/auth. The address is http: ALLOW_INSECURE_APP_URL=1 is the documented way for a local trial (docs/DOCKER.md).
 */
export function prodServerEnv(): Record<string, string> {
  return {
    ...sharedServerEnv(E2E_PROD_ORIGIN),
    NODE_ENV: "production",
    UPSTASH_REDIS_REST_URL: "https://placeholder.upstash.io",
    UPSTASH_REDIS_REST_TOKEN: "placeholder-token-for-e2e-only",
    ALLOW_INSECURE_APP_URL: "1",
    PORT: String(E2E_PROD_PORT),
  };
}

/** What both servers have in common: local database, all foreign services off. */
function sharedServerEnv(origin: string): Record<string, string> {
  const supabase = localSupabase();
  return {
    ...blankedTemplate(),
    NEXT_PUBLIC_SUPABASE_URL: supabase.url,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: supabase.anonKey,
    SUPABASE_SERVICE_ROLE_KEY: supabase.serviceRoleKey,
    NEXT_PUBLIC_APP_URL: origin,
    // So signIn() can name an address of its own per account (e2e/support/fixtures.ts).
    TRUSTED_PROXY_HOPS: "1",
    API_KEY_ENCRYPTION_SECRET: runSecret("E2E_BYOK_SECRET"),
  };
}
