/**
 * Checks that the .env file(s) a Docker Compose run is actually going to read carry every variable that setup needs — before
 * `docker compose up` starts pulling images and building, not after the container is up and the first API call 429s.
 * The trap this exists for: docker-compose.prod.yml's runtime vars come from `.env` via `env_file:`, but the "production" command
 * in DOCKER.md is `docker compose -f docker-compose.prod.yml --env-file .env.local up --build -d` — that `--env-file` flag controls
 * Compose's own ${VAR} INTERPOLATION (used for the NEXT_PUBLIC_* build args baked into the client bundle), a completely different
 * mechanism from `env_file:`. A "prod" run therefore depends on TWO files at once, for two different reasons, and it is easy to fill in one and forget the other.
 * Mirrors src/server/env.ts's own required-variable list (kept in sync by hand: that file is a TS module meant for the Next.js
 * runtime, not something this plain Node script can import without a build step) — with one deliberate difference: `dev` only
 * requires what dev genuinely cannot run without. `prod` requires everything env.ts's boot check would refuse to start without, unchanged.
 * `API_KEY_ENCRYPTION_SECRET` and the two UPSTASH_* values are deliberately missing from DEV_RUNTIME_REQUIRED: without the secret
 * the app runs locally, only "own API keys" can't be saved (crypto.ts throws, there is no fixed fallback key), and rate-limit.ts
 * uses an in-memory limiter outside production. `SUPABASE_SERVICE_ROLE_KEY` and the values for Supabase and the app address apply
 * in both modes: there is no local substitute for a whole auth and database backend.
 * Usage: node scripts/check-env.mjs dev | prod
 * Wired into `npm run docker:dev` / `npm run docker:prod` (package.json).
 */

import { existsSync, readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath, pathToFileURL } from "url";

const ROOT = dirname(fileURLToPath(import.meta.url)) + "/..";

// What a LOCAL dev container genuinely cannot run without. Supabase is a
// hosted backend with no in-process substitute in this codebase; everything
// else has a dev-safe fallback (Upstash) or only degrades a specific feature
// (the BYOK secret -> own keys can't be saved, ZAI_API_KEY -> stub-mode chat
// replies, both handled by assertEnv's warning, not this gate).
const DEV_RUNTIME_REQUIRED = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "NEXT_PUBLIC_APP_URL",
];

// Full production set. Every one of these is a hard boot-time requirement in env.ts's assertEnv() when NODE_ENV=production, and
// stays exactly that strict here. As there, only the two UPSTASH_* values drop out in single-process operation (SELF_HOSTED=1 in
// .env, src/server/self-hosted.ts): one process, the rate limit counts in memory.
const PROD_RUNTIME_REQUIRED = [
  ...DEV_RUNTIME_REQUIRED,
  "API_KEY_ENCRYPTION_SECRET",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
];
const OPTIONAL_WHEN_SELF_HOSTED = ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"];

// docker-compose.prod.yml's build.args block — these get baked into the
// client bundle at build time, a missing one here isn't a boot-time crash
// like the list above, but a silently broken build (empty Supabase URL
// compiled in).
const BUILD_ARGS_REQUIRED = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
];

/**
 * The value after `=`, read the way Docker Compose reads it: a quoted value ends at its closing quote, so a `#` inside
 * the quotes stays and a comment after them is dropped. In an unquoted value, a `#` after a space starts a comment
 * (`SELF_HOSTED=1 # laptop` is `1`), while `abc#def` keeps its `#`.
 */
export function parseEnvValue(raw) {
  const value = raw.trim();
  const quote = value[0];
  if (quote === '"' || quote === "'") {
    const end = value.indexOf(quote, 1);
    if (end !== -1) return value.slice(1, end);
  }
  return value.replace(/(^|\s)#.*$/, "").trim();
}

/** The variables of a .env file's text. Blank lines, whole-line comments and lines without `=` are skipped. */
export function parseEnv(text) {
  const vars = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const eq = trimmed.indexOf("=");
    vars[trimmed.slice(0, eq).trim()] = parseEnvValue(trimmed.slice(eq + 1));
  }
  return vars;
}

function readEnvFile(relativePath) {
  const path = join(ROOT, relativePath);
  if (!existsSync(path)) return null;
  return parseEnv(readFileSync(path, "utf8"));
}

function missing(vars, required) {
  return required.filter((key) => !vars[key] || vars[key].length === 0);
}

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exitCode = 1;
}

// Run as a script (`node scripts/check-env.mjs dev`), and only then: the tests import parseEnv without running a check.
function main() {
  const mode = process.argv[2];
  if (mode !== "dev" && mode !== "prod") {
    console.error("Usage: node scripts/check-env.mjs dev|prod");
    process.exitCode = 2;
    return;
  }

  if (mode === "dev") {
    const vars = readEnvFile(".env.local");
    if (!vars) {
      fail(".env.local is missing. docker-compose.yml (the dev stack) reads the runtime variables from it.");
    } else {
      const gaps = missing(vars, DEV_RUNTIME_REQUIRED);
      if (gaps.length > 0) {
        fail(`.env.local: ${gaps.length} variable(s) missing or empty:\n  - ${gaps.join("\n  - ")}`);
      }
    }
  } else {
    // docker-compose.prod.yml's two files, checked against what each is
    // actually used for — see the module comment above.
    const runtimeVars = readEnvFile(".env");
    if (!runtimeVars) {
      fail(".env is missing. docker-compose.prod.yml reads the container's runtime variables from it (env_file).");
    } else {
      const selfHosted = runtimeVars.SELF_HOSTED?.trim() === "1";
      const required = selfHosted
        ? PROD_RUNTIME_REQUIRED.filter((key) => !OPTIONAL_WHEN_SELF_HOSTED.includes(key))
        : PROD_RUNTIME_REQUIRED;
      const gaps = missing(runtimeVars, required);
      if (gaps.length > 0) {
        fail(`.env: ${gaps.length} runtime variable(s) missing or empty:\n  - ${gaps.join("\n  - ")}`);
      }
    }

    const buildVars = readEnvFile(".env.local");
    if (!buildVars) {
      fail(
        ".env.local is missing. The production Compose command needs --env-file .env.local " +
          "for the NEXT_PUBLIC_* build args, which is a DIFFERENT file from the runtime variables above."
      );
    } else {
      const gaps = missing(buildVars, BUILD_ARGS_REQUIRED);
      if (gaps.length > 0) {
        fail(
          `.env.local: ${gaps.length} build variable(s) for the NEXT_PUBLIC_* args missing:\n  - ${gaps.join("\n  - ")}`
        );
      }
    }
  }

  if (process.exitCode !== 1) {
    console.log(`✓ The env files for '${mode}' look complete.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
