import "server-only";

import { hasSelfHostedOnVercel, isSelfHosted } from "@/server/self-hosted";

// Startup validation of the environment.
//
// Several variables are not "recommended" but load-bearing: without them the
// app comes up, serves its public pages, and then fails at the first thing a
// signed-in user does — with an error that points nowhere near the cause. The
// worst of those is Upstash: rate-limit.ts deliberately fails CLOSED in
// production when it isn't configured, so every API route answers 429 and the
// app looks rate-limited rather than misconfigured.
//
// This turns all of that into one loud message at boot, listing exactly what is
// missing, instead of a diagnosis session per variable.

type EnvRequirement = {
  name: string;
  why: string;
};

const REQUIRED_IN_PRODUCTION: EnvRequirement[] = [
  {
    name: "NEXT_PUBLIC_SUPABASE_URL",
    why: "Without Supabase there is no sign-in and no data.",
  },
  {
    name: "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    why: "Without Supabase there is no sign-in and no data.",
  },
  {
    name: "SUPABASE_SERVICE_ROLE_KEY",
    why: "Deleting an account (/api/account) needs admin rights.",
  },
  {
    name: "NEXT_PUBLIC_APP_URL",
    why:
      "Otherwise confirmation and password reset emails link to " +
      "http://localhost:3000 (see siteUrl in shared/lib/site-url.ts).",
  },
  {
    name: "API_KEY_ENCRYPTION_SECRET",
    why: "Without it, users cannot save their own API keys (server/security/crypto.ts).",
  },
  {
    name: "UPSTASH_REDIS_REST_URL",
    why:
      "In production the rate limit fails closed on purpose: WITHOUT Upstash EVERY API route " +
      "answers 429 and the app is unusable. An installation in one process can set SELF_HOSTED=1 instead.",
  },
  {
    name: "UPSTASH_REDIS_REST_TOKEN",
    why: "See UPSTASH_REDIS_REST_URL.",
  },
];

// Deliberately a plain record rather than NodeJS.ProcessEnv: Next augments that
// type with a required NODE_ENV, which makes every partial fixture in a test a
// type error for no benefit here. These functions only ever read string keys.
type EnvLike = Record<string, string | undefined>;

function isBlank(value: string | undefined): boolean {
  return value === undefined || value.trim() === "";
}

/** 32 characters of randomness carry 128 bits as hex, 192 as base64: enough that guessing against a database dump gets nowhere. */
export const MIN_ENCRYPTION_SECRET_LENGTH = 32;

// Parts of placeholders from templates. Long enough that a real random value does not contain them by chance: this check
// must never stop a running production out of bad luck. Deliberately not "secret" or "test" alone.
const PLACEHOLDER_MARKERS = [
  "placeholder",
  "changeme",
  "change-me",
  "change_me",
  "replaceme",
  "replace-me",
  "replace_me",
  "your-secret",
  "your_secret",
  "yoursecret",
  "do-not-use",
  "insecure",
  "example",
];

/** No random value of this length has so few distinct characters, not even in hex ("aaaa…", "abcabc…"). */
const MIN_DISTINCT_SECRET_CHARS = 8;

/**
 * What speaks against this value of API_KEY_ENCRYPTION_SECRET, otherwise null. It becomes key material directly
 * (server/security/crypto.ts), so it must itself be long randomness. Does not apply to the old value of a rotation: one
 * should be able to move away from a weak secret. The value itself is never in a message.
 */
export function encryptionSecretProblem(secret: string): "too_short" | "placeholder" | null {
  if (secret.length < MIN_ENCRYPTION_SECRET_LENGTH) return "too_short";
  const lower = secret.toLowerCase();
  if (PLACEHOLDER_MARKERS.some((marker) => lower.includes(marker))) return "placeholder";
  if (new Set(secret).size < MIN_DISTINCT_SECRET_CHARS) return "placeholder";
  return null;
}

/**
 * Requirements that only apply given some other part of the configuration.
 *
 * TURNSTILE_SECRET is the one case: unconditionally requiring it would force
 * Cloudflare setup on every deployment, including ones that deliberately run
 * without a captcha (site key unset → the widget renders nothing). Requiring it
 * only alongside the site key targets the state that actually matters — the
 * widget visible to visitors while nothing on the server redeems what it
 * produces. That combination is not a degraded captcha, it is a decorative one,
 * and it is precisely what shipped unnoticed until 2026-08-02.
 */
function conditionalRequirements(env: EnvLike): EnvRequirement[] {
  if (isBlank(env.NEXT_PUBLIC_TURNSTILE_SITE_KEY)) return [];
  return [
    {
      name: "TURNSTILE_SECRET",
      why:
        "NEXT_PUBLIC_TURNSTILE_SITE_KEY is set, so every visitor sees the human check, " +
        "but without the secret nothing verifies it (see server/security/turnstile.ts).",
    },
  ];
}

/** In single-instance operation (server/self-hosted.ts) the rate limit counts in the one process's memory: Upstash is not required there. */
const OPTIONAL_WHEN_SELF_HOSTED = new Set(["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"]);

/** Missing required variables for the given environment, in declaration order. */
export function missingProductionEnv(
  env: EnvLike = process.env
): EnvRequirement[] {
  const selfHosted = isSelfHosted(env);
  return [...REQUIRED_IN_PRODUCTION, ...conditionalRequirements(env)].filter(
    (requirement) =>
      isBlank(env[requirement.name]) && !(selfHosted && OPTIONAL_WHEN_SELF_HOSTED.has(requirement.name))
  );
}

/**
 * True for an own installation that trusts no forwarding header: all anonymous requests then share one rate-limit counter
 * (server/security/rate-limit.ts, clientIp). Safe, but too tight for visitors behind a proxy, hence a warning and no abort.
 */
export function hasNoTrustedClientIp(env: EnvLike = process.env): boolean {
  return env.NODE_ENV === "production" && isBlank(env.VERCEL) && isBlank(env.TRUSTED_PROXY_HOPS);
}

/** True when no server-side model provider is configured (stub mode). The own endpoint needs address AND model. */
export function hasNoModelProvider(env: EnvLike = process.env): boolean {
  return isBlank(env.ZAI_API_KEY) && isBlank(env.GEMINI_API_KEY) && !hasModelEndpoint(env);
}

function hasModelEndpoint(env: EnvLike): boolean {
  return !isBlank(env.LLM_BASE_URL) && !isBlank(env.LLM_MODEL);
}

/**
 * What is wrong with the own model endpoint (LLM_BASE_URL, server/llm/config.ts), otherwise null. All of it starts, but the
 * chat then does not answer through that endpoint: hence a warning with the reason.
 *
 * - `no_model`: address without LLM_MODEL. A model name is required; there is no default for foreign servers.
 * - `shadowed`: ZAI_API_KEY or GEMINI_API_KEY is also set and comes first.
 * - `needs_self_hosted`: an http address without SELF_HOSTED=1. The call then fails on the same check as an endpoint a user
 *   enters (server/security/url-safety.ts); that also checks https targets in the own network, but only at call time,
 *   because it has to resolve the name.
 */
export function modelEndpointProblem(env: EnvLike = process.env): "no_model" | "shadowed" | "needs_self_hosted" | null {
  if (isBlank(env.LLM_BASE_URL)) return null;
  if (isBlank(env.LLM_MODEL)) return "no_model";
  if (!isBlank(env.ZAI_API_KEY) || !isBlank(env.GEMINI_API_KEY)) return "shadowed";
  if (isSelfHosted(env)) return null;
  return env.LLM_BASE_URL!.trim().toLowerCase().startsWith("https://") ? null : "needs_self_hosted";
}

/**
 * True when a PRODUCTION deployment carries a non-https NEXT_PUBLIC_APP_URL.
 *
 * Being merely *set* is not enough for this one, which is why the presence check above cannot catch it: the value is
 * load-bearing twice over, and a plausible-but-wrong value (a leftover http://localhost:3000, say) boots perfectly and then
 * breaks both silently.
 *
 * 1. secureCookieOptions (server/supabase/cookie-options.ts) decides whether the session cookie gets the `Secure` flag by
 *    asking whether siteUrl() is https. Non-https here means production session cookies are written WITHOUT Secure, i.e. a
 *    browser will send them over plaintext http.
 * 2. siteUrl() builds the absolute links in confirmation and password-reset mails, so every new signup would be mailed a
 *    link into localhost.
 *
 * So startup aborts. Whoever only tries the image locally over http says so explicitly: ALLOW_INSECURE_APP_URL=1 turns it
 * into a warning (docs/DOCKER.md). Behind a proxy that terminates TLS, the public https address belongs here.
 */
export function hasInsecureAppUrl(env: EnvLike = process.env): boolean {
  if (env.NODE_ENV !== "production") return false;
  const url = env.NEXT_PUBLIC_APP_URL;
  if (isBlank(url)) return false; // already covered as a missing requirement
  return !url!.trim().toLowerCase().startsWith("https://");
}

/**
 * True while a secret rotation is open: a previous encryption secret is set and
 * differs from the current one (Betriebs-Audit 04.10.2026).
 *
 * Not an error, it is the intended state DURING a rotation. It is a warning
 * because the state is meant to be temporary: with the previous secret still
 * set, the old secret stays valid for every row that was not re-encrypted yet,
 * which defeats the point of rotating if it is left there. Without a reminder at
 * boot, "temporary" tends to become permanent.
 */
export function hasOpenEncryptionRotation(env: EnvLike = process.env): boolean {
  const previous = env.API_KEY_ENCRYPTION_SECRET_PREVIOUS;
  if (isBlank(previous)) return false;
  return previous !== env.API_KEY_ENCRYPTION_SECRET;
}

function chatWithoutProvider(isProduction: boolean): string {
  return isProduction
    ? "The chat only answers accounts that have stored their own API key."
    : "The chat runs in stub mode and answers with a demo reply.";
}

const DEVELOPMENT_NOTE = "(Only a warning in development, an error in production.)";

/**
 * Checks the environment once at server startup (wired up in
 * src/instrumentation.ts).
 *
 * Throws in production: a deployment that cannot serve a signed-in user should
 * fail visibly at boot rather than come up green and break on first use. Only
 * warns everywhere else — a dev machine without Upstash is normal and
 * supported (the in-memory limiter covers it).
 */
export function assertEnv(env: EnvLike = process.env): void {
  const isProduction = env.NODE_ENV === "production";
  const missing = missingProductionEnv(env);

  if (hasSelfHostedOnVercel(env)) {
    throw new Error(
      "[env] SELF_HOSTED=1 is only for an installation in one process (npm start, Docker). Vercel runs " +
        "many instances, where a rate limit in memory limits nothing. Remove the variable."
    );
  }

  if (hasNoModelProvider(env)) {
    // Not fatal: outside production, stub mode keeps the whole flow testable without a key. In production there is no stub
    // (server/model-call.ts answers 503), but accounts with a key of their own can still chat.
    console.warn(
      "[env] No model provider is configured (ZAI_API_KEY / GEMINI_API_KEY / LLM_BASE_URL with LLM_MODEL). " +
        chatWithoutProvider(isProduction)
    );
  }

  const endpointProblem = modelEndpointProblem(env);
  if (endpointProblem) {
    console.warn(
      "[env] LLM_BASE_URL is set but not used: " +
        {
          no_model: "LLM_MODEL is missing (the name of the model on that server, such as qwen3).",
          shadowed: "ZAI_API_KEY or GEMINI_API_KEY is set too and comes first. Leave both empty to use your own endpoint.",
          needs_self_hosted:
            "the address is http, which is only allowed with SELF_HOSTED=1 (docs/SETUP.md, \"Self-hosting\").",
        }[endpointProblem]
    );
  }

  if (hasInsecureAppUrl(env)) {
    const detail =
      `[env] NEXT_PUBLIC_APP_URL is not https in production (${env.NEXT_PUBLIC_APP_URL}). As a result, session ` +
      "cookies are set WITHOUT the Secure flag (server/supabase/cookie-options.ts), and confirmation and " +
      "password reset emails link to this address. Set it to the public https address of the installation";
    if (env.ALLOW_INSECURE_APP_URL !== "1") {
      throw new Error(`${detail}, or set ALLOW_INSECURE_APP_URL=1 to try it locally (docs/DOCKER.md).`);
    }
    console.warn(`${detail}. It only runs because of ALLOW_INSECURE_APP_URL=1.`);
  }

  if (hasNoTrustedClientIp(env)) {
    console.warn(
      "[env] TRUSTED_PROXY_HOPS is not set. As a result, forwarding headers are ignored and all anonymous " +
        "requests (sign-in, contact form, terminal sign-in) share one rate limit counter. Behind a reverse " +
        "proxy, enter the number of proxies (docs/DOCKER.md)."
    );
  }

  if (hasOpenEncryptionRotation(env)) {
    console.warn(
      "[env] API_KEY_ENCRYPTION_SECRET_PREVIOUS is set: a rotation of the encryption secret is still open. " +
        "The app can still read keys stored under the old secret, and the old secret stays valid until it is " +
        "removed. Re-encrypt with scripts/rotate-byok-secret.mjs, then delete the variable " +
        "(docs/SETUP.md, \"Rotating the BYOK secret\")."
    );
  }

  const secret = env.API_KEY_ENCRYPTION_SECRET;
  const secretProblem = isBlank(secret) ? null : encryptionSecretProblem(secret!);
  if (secretProblem) {
    const detail =
      "[env] API_KEY_ENCRYPTION_SECRET is " +
      (secretProblem === "too_short"
        ? `shorter than ${MIN_ENCRYPTION_SECRET_LENGTH} characters`
        : "a placeholder or not random") +
      ". Generate a new value (command in .env.example); if keys are already stored, go through the rotation " +
      "(docs/SETUP.md, \"Rotating the BYOK secret\").";
    if (isProduction) throw new Error(detail);
    console.warn(`${detail} ${DEVELOPMENT_NOTE}`);
  }

  if (missing.length === 0) return;

  const detail = missing.map((m) => `  - ${m.name}: ${m.why}`).join("\n");
  const summary = `${missing.length} required environment variable(s) missing:\n${detail}`;

  if (isProduction) {
    throw new Error(
      `[env] ${summary}\nSee .env.example. The start is aborted because the app would be unusable without them.`
    );
  }

  console.warn(`[env] ${summary}\n${DEVELOPMENT_NOTE}`);
}
