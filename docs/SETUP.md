# Setup, operations and structure

For running promptprinter.app and for everyone who wants to run the project themselves: the code is under the
[MIT License](../LICENSE); the name, the logo and the pictures of Finn are excluded (README, "License"). What
PromptPrinter is and does is described in the [README](../README.md).

## Tech stack

- **Next.js 16** (App Router) · **React 19** · **TypeScript** (strict)
- **Supabase**: auth, Postgres, row-level security
- **Z.ai (GLM)** as the default model, Gemini as the second provider, plus users' own keys (Anthropic, OpenAI,
  Gemini, OpenAI-compatible endpoints); self-hosted, your own model through an OpenAI-compatible interface
  (Ollama, see "Self-hosting"); without a key the stub mode runs
- **Upstash Redis** for rate limiting · **Vercel** for hosting
- **Tailwind** with an HSL token system · **Framer Motion** · **next-themes**
- **Vitest** for unit tests · **Docker** for dev (hot reload) and prod (standalone)

## Quick start

```bash
# 1. Dependencies
npm install

# 2. Create the env file (see "Environment" below)
cp .env.example .env.local
#   → enter NEXT_PUBLIC_SUPABASE_URL / _ANON_KEY and SUPABASE_SERVICE_ROLE_KEY

# 3. Apply the database migrations
#    Supabase SQL editor or CLI: ALL files in supabase/migrations/,
#    in order, from 0001 upwards (no end number is given here because it would
#    go stale with every new migration, M-23 in the audit of 2026-09-06).

# 4. Dev server
npm run dev          # http://localhost:3000
```

Without `ZAI_API_KEY` (or `GEMINI_API_KEY` as the second provider, or `LLM_BASE_URL` with `LLM_MODEL` for your own
model, see "Self-hosting"), `/api/chat` answers in **stub mode** (a demo reply), so the flow can be tested without
using API quota. Model access is encapsulated in [`src/server/llm/`](../src/server/llm/index.ts) (Z.ai primary,
Gemini secondary).

The project memory analysis deliberately has **no** stub: an invented list of facts would be worse than none,
because it would travel into every prompt of the project afterwards. Without a provider key it declines, locally
too.

<a id="selbst-betreiben"></a>

## Self-hosting

PromptPrinter also runs without the services behind promptprinter.app: no Upstash, Turnstile or Resend, with your
own model through OpenAI's chat interface (`/v1/chat/completions`). The default is [Ollama](https://ollama.com);
any other server with this interface works too (LM Studio, llama.cpp, vLLM, OpenRouter). You need Node 24, Docker
(for the local Supabase stack) and the model server.

### The switch: `SELF_HOSTED=1`

Self-hosted mode ([`src/server/self-hosted.ts`](../src/server/self-hosted.ts)) is meant for an installation in
**one** process (`npm run dev`, `npm start`, the Docker image). Only the value `1` turns it on, and it changes
exactly three things:

| | Without `SELF_HOSTED` (promptprinter.app) | With `SELF_HOSTED=1` |
|---|---|---|
| Upstash | required in production, otherwise the start aborts | optional, the rate limit counts in the memory of the process |
| `LLM_BASE_URL` | a public https address only | also `localhost`, your own network, the Docker host, also http |
| Plan | Free chats only with free prompts or your own key | every account chats on `LLM_BASE_URL`, without a free allowance |

Unchanged in self-hosted mode too:

- Endpoints that users enter under "Your own API keys" can never be local (SSRF block,
  [`url-safety.ts`](../src/server/security/url-safety.ts)): otherwise any account could make the server send
  requests into the operator's network.
- The hourly limit per account and the daily budget (`LLM_DAILY_CALL_BUDGET`, only effective with Upstash) still
  apply.
- The startup check requires Supabase, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_APP_URL` and
  `API_KEY_ENCRYPTION_SECRET`, and in production an https address (or `ALLOW_INSECURE_APP_URL=1`).
- The switch never applies on Vercel: many instances run there, and a limiter in memory limits nothing. With
  `SELF_HOSTED=1` the start aborts there instead of silently ignoring the value.

A turn on your own endpoint needs no consent for Z.ai (that applies only to the Z.ai path,
[`consent.ts`](../src/server/consent.ts)). Without `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, Turnstile is off (the forms
work without the human check), and without `RESEND_API_KEY` the contact form says it is currently unavailable.
None of this stops the start.

### 1. Model

```bash
ollama pull qwen3
```

Ollama then listens on `http://localhost:11434`. For another server, set `LLM_BASE_URL` to its base address
(`http://localhost:1234/v1` for LM Studio), and `LLM_API_KEY` only if it asks for a key.

### 2. Code and database

The database is the same local Supabase stack as for the [end-to-end tests](#end-to-end-tests): Postgres, auth,
storage and a mail inbox (Mailpit), built from `supabase/migrations/`. The confirmation email is off there, so a
new account can chat right away.

```bash
git clone https://github.com/BajKasum/PromptPrinter.git
cd PromptPrinter
npm ci
npx --yes supabase@2.119.0 start
npx --yes supabase@2.119.0 status -o env
```

The migrations set the privileges of `anon` and `authenticated` per table themselves (from 0065), independent of
the database's default privileges; an older installation catches up with the new migrations.

`status -o env` shows `API_URL` (`http://127.0.0.1:54321`), `ANON_KEY` and `SERVICE_ROLE_KEY`. The Supabase Studio
is at `http://127.0.0.1:54323`, the emails at `http://127.0.0.1:54324`.

Supabase builds the links in emails from the Site URL, in the local stack `site_url` in `supabase/config.toml`
(`http://localhost:3000`). If the app runs under another address, enter it there, then `supabase stop` and
`start`; for a hosted Supabase project, in the dashboard under *Authentication → URL Configuration*.

### 3. Environment

```bash
cp .env.example .env.local
```

Enter these values in `.env.local` (leave the other lines of the template empty):

```bash
SELF_HOSTED=1
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY from supabase status>
SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY from supabase status>
NEXT_PUBLIC_APP_URL=http://localhost:3000
API_KEY_ENCRYPTION_SECRET=<output of: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))">
LLM_BASE_URL=http://localhost:11434/v1
LLM_MODEL=qwen3
```

`ZAI_API_KEY` and `GEMINI_API_KEY` stay empty: they would take precedence over your own endpoint, and the start
warns about that.

### 4. Start

Development, with hot reload:

```bash
npm run dev
```

Built, as in operation:

```bash
npm run build
npm start
```

Open `http://localhost:3000`, create an account and chat. For `npm start`, `.env.local` also needs
`ALLOW_INSECURE_APP_URL=1` as long as the address is http; with a reverse proxy that terminates TLS, use the https
address in `NEXT_PUBLIC_APP_URL` and set `TRUSTED_PROXY_HOPS` instead ([DOCKER.md](DOCKER.md), "Running behind a
reverse proxy").

<a id="mit-docker"></a>

### With Docker

The production image reads build and runtime values from `.env`. From inside the container, your own computer is
`host.docker.internal`; `docker-compose.prod.yml` adds the name through `extra_hosts`, so that it works on Linux
too:

```bash
cp .env.local .env
```

Change in `.env`:

```bash
NEXT_PUBLIC_APP_URL=http://localhost:3001
ALLOW_INSECURE_APP_URL=1
LLM_BASE_URL=http://host.docker.internal:11434/v1
NEXT_PUBLIC_SUPABASE_URL=http://host.docker.internal:54321
```

```bash
docker compose -f docker-compose.prod.yml up --build -d
```

The app then runs on `http://localhost:3001`.

`NEXT_PUBLIC_SUPABASE_URL` is baked in at build time and applies to the browser AND the server in the container:
both must reach Supabase under the same address. `127.0.0.1` inside the container points to the container itself,
hence `host.docker.internal`. The browser on your own computer must resolve this name too, to your own computer.
Docker Desktop writes a line into the hosts file for this, with the IP address of that moment: if the computer
changes networks, it points nowhere. Then change the line to `127.0.0.1 host.docker.internal`, or use a hosted
Supabase project (one address for both).

On Linux, Ollama listens only on `127.0.0.1`, so a container cannot reach it through `host-gateway`. Docker
Desktop forwards there; on Linux, Ollama needs `OLLAMA_HOST=0.0.0.0` (and a firewall in front).

### Start problems

The server checks its settings once at the start ([`src/server/env.ts`](../src/server/env.ts)); its messages begin with
`[env]`. The table lists the part of the message to look for.

In production, these stop the start:

| Message | Cause | Fix |
|---|---|---|
| `required environment variable(s) missing` | A mandatory value is not set or empty. The message lists each one with the reason. In development it is only a warning. | Fill in the listed variables, see [Environment](#3-environment). |
| `UPSTASH_REDIS_REST_URL` in that list | Without Upstash, production expects `SELF_HOSTED=1`. | Set `SELF_HOSTED=1` for an installation in one process, otherwise set up Upstash. |
| `TURNSTILE_SECRET` in that list | `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set without its secret. | Set both, or leave both empty. |
| `NEXT_PUBLIC_APP_URL is not https in production` | The address of the app starts with `http://`. | Enter the public https address. To try it on your own computer, set `ALLOW_INSECURE_APP_URL=1`; the message then stays as a warning. |
| `API_KEY_ENCRYPTION_SECRET is` followed by `shorter than` or `a placeholder or not random` | The secret is too weak to encrypt stored keys. In development it is only a warning. | Generate one with the command under [Environment](#3-environment). If keys are already stored, go through the [rotation](#rotating-the-byok-secret). |
| `SELF_HOSTED=1 is only for an installation in one process` | The switch is set on Vercel. Development stops too. | Remove the variable there. |

These are warnings, the app starts:

| Message | Cause | Fix |
|---|---|---|
| `No model provider is configured` | There is neither a provider key nor `LLM_BASE_URL` with `LLM_MODEL`. | Set `LLM_BASE_URL` and `LLM_MODEL`, see [Model](#1-model). Until then, development answers with a demo reply, and production only answers accounts with their own API key. |
| `LLM_BASE_URL is set but not used` | The message ends with the reason: `LLM_MODEL is missing`, another provider key `comes first`, or `the address is http` without `SELF_HOSTED=1`. | Set `LLM_MODEL`, empty `ZAI_API_KEY` and `GEMINI_API_KEY`, or set `SELF_HOSTED=1`. |
| `TRUSTED_PROXY_HOPS is not set` | The app does not know how many proxies stand in front of it, so all anonymous requests share one rate limit. | Behind a reverse proxy, enter the number of proxies ([DOCKER.md](DOCKER.md), "Running behind a reverse proxy"). Without a proxy, ignore it. |
| `API_KEY_ENCRYPTION_SECRET_PREVIOUS is set` | A rotation of the secret is not finished. | Finish the [rotation](#rotating-the-byok-secret), then delete the variable. |

`npm run docker:dev` and `npm run docker:prod` check the env files before they build
([`scripts/check-env.mjs`](../scripts/check-env.mjs)):

| Message | Cause | Fix |
|---|---|---|
| `.env is missing` | The production container reads its values from `.env`. | Create it, see [With Docker](#with-docker). |
| `.env.local is missing` | The dev container reads its values from `.env.local`, the production build its `NEXT_PUBLIC_*` values. | Create it, see [Environment](#3-environment). |
| `variable(s) missing or empty` or `build variable(s) for the NEXT_PUBLIC_* args missing` | The named file lacks the listed values. | Fill them in, in exactly that file. |

<a id="aktualisieren"></a>

### Updating

Switch to the version you want (`git pull` or a tag from the releases), then:

```bash
npm ci
npx --yes supabase@2.119.0 stop
npx --yes supabase@2.119.0 start
npx --yes supabase@2.119.0 migration up
```

`stop` and `start` make the local stack reread `config.toml` and the mail templates, the data stays. `migration up`
applies the new migrations to the existing database. Then rebuild and start. This sequence has not been rehearsed
on an existing installation.

A hosted Supabase project gets the migrations with `supabase db push`. Its auth settings and mail templates are
maintained in the dashboard: [Auth emails](#auth-emails-own-sending) and
[Changing the password](#changing-the-password).

### What stays different in self-hosted mode

- **One process.** Several instances behind a load balancer would need Upstash, otherwise each counts on its own.
  Then leave out `SELF_HOSTED` and set up Upstash.
- **Whoever signs up chats on your model.** An installation that is on the internet is therefore open to anyone
  who creates an account. The hourly limit slows this down but does not close sign-up: for that, turn it off in
  `supabase/config.toml` (`[auth]`, `enable_signup = false`, then `supabase stop` and `start`) or in the Supabase
  dashboard once your own accounts exist.
- **http.** The pages' policy carries `upgrade-insecure-requests`. On `http://localhost` the browser therefore
  rewrites redirects to https, which then lead nowhere (an error message in the console, the page loads anyway).
  For real operation, put TLS in front.
- **Speed Insights** measures only on Vercel (`VERCEL` set) and loads nothing on your own installation
  ([Speed measurement](#speed-measurement-vercel-speed-insights)).
- **Time limits.** The endpoint has 60 seconds until the first piece of text, then 45 seconds of idle time, and
  270 seconds per turn, retries included (`LLM_STREAM_IDLE_TIMEOUT_MS`, `LLM_STREAM_TOTAL_TIMEOUT_MS`, the total
  limit at most 285). The project memory analysis has 60 seconds. A large model on a CPU can exceed this; then
  use a smaller model.
- **Finish reason.** If the endpoint reports `finish_reason` `length` (also `max_tokens`, `model_length`,
  `model_context_window_exceeded`), the reply is marked "Cut off", and likewise if the stream ends without
  `finish_reason` and without `data: [DONE]`. `[DONE]` without a reason counts as finished. An `error` in the
  stream and `content_filter` end like a failure.
- **Images** go to the endpoint as `image_url`. A model without vision rejects or ignores them.
- **Thinking models** (such as qwen3): if the server sends the reasoning as `reasoning_content` or as
  `<think>…</think>` in the text, it appears in the chat. How Ollama does this has not been checked; if in doubt,
  use a model without a thinking mode or turn thinking off on the server.

### Checked and not checked

Checked on 2026-11-18, with the local Supabase stack and a stub server that imitates Ollama's interface
(`POST /v1/chat/completions`, stream as SSE), in the browser (Chromium, headless): `npm run build` and
`npm start` with `SELF_HOSTED=1` and without Upstash, as well as the image from the `Dockerfile` (target
`runner`), started with `docker run` using the same values as in `docker-compose.prod.yml` (the compose file
itself only with `docker compose config`). In each case: start without abort, `/api/health` 200, a free account
signs up, sees no key hint, gets the reply through `LLM_BASE_URL` (without an Authorization header, with Finn's
system prompt), the history is there after a reload, and a project can be created. For the browser in the Docker
run, `host.docker.internal` pointed to `127.0.0.1` (see "With Docker").

Not checked: a real Ollama and a real model (the quality of Finn's prompts with small local models has not been
measured), Linux as a Docker host, LM Studio and the other servers.

## Releases

- **Web app:** a tag `vX.Y.Z` on `main` and a GitHub release for it, release notes in English. Numbering follows
  SemVer: bug fixes raise the last digit, new features the middle one, a break the first one (for example a
  migration that an existing installation does not survive without manual work). `version` in `package.json` and
  in the lockfile carries the same number (`npm version X.Y.Z --no-git-tag-version`).
- **Release notes** name what self-hosters have to do (new migrations, changed mail templates) and what is
  untested. No details about open security holes.
- **Terminal app:** on npm as `promptprinter`, with its own number and its own path
  ([cli/CLAUDE.md](../cli/CLAUDE.md), in German). The entry in the MCP Registry (`cli/server.json`) is described
  there too; it follows only after the npm version.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server with hot reload (Turbopack) |
| `npm run dev:docker` | Dev server with webpack instead of Turbopack, used by the dev Docker image (`Dockerfile`, `docker-compose.yml`, see [DOCKER.md](DOCKER.md)) |
| `npm run build` | Production build (standalone) |
| `npm run start` | Start the built app |
| `npm run lint` | ESLint CLI (`eslint . --max-warnings 0`, any warning stops the gate) |
| `npm run audit:gate` | Dependency audit split by tree (`scripts/audit-gate.mjs`), part of the gate in [CONTRIBUTING.md](../CONTRIBUTING.md) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test` | Vitest (unit tests) |
| `npm run test:coverage` | The same tests with coverage measurement (V8), writes `coverage/` and a table per directory (see "Test coverage") |
| `npm run docker:dev` | Check the env files, then start the dev stack with Docker Compose (see [DOCKER.md](DOCKER.md)) |
| `npm run docker:prod` | Check the env files, then start the production stack with Docker Compose (see [DOCKER.md](DOCKER.md)) |
| `npm run test:e2e` | Playwright smoke tests in the browser against a local Supabase stack (see "End-to-end tests", needs Docker) |
| `npm run test:e2e:prod` | The same technique against the production build (`next build`, `next start`), see "Browser test against the production build" |
| `node scripts/check-env.mjs dev` / `prod` | Check that the env files a Docker run reads carry every needed variable (also runs inside `docker:dev` / `docker:prod`) |
| `node scripts/rotate-byok-secret.mjs` | Re-encrypt the stored BYOK keys after rotating `API_KEY_ENCRYPTION_SECRET` (see "Rotating the BYOK secret") |
| `node scripts/take-screenshots.mjs` | Screenshots of all pages in light and dark → `screenshots_Docs/` (needs a running dev server, Chrome and `SCREENSHOT_EMAIL`/`SCREENSHOT_PASSWORD` in `.env.local`) |
| `node scripts/reconcile-project-files-storage.mjs` | Find orphaned objects in `project-files` or `chat-attachments`, remove them with `--delete` (see "Orphaned files in storage") |

## Environment

Template: [`.env.example`](../.env.example). Which file is read where:

| File | Read by |
|---|---|
| `.env.local` | `npm run dev`, dev Docker (`docker-compose.yml`), screenshot script |
| `.env` | prod Docker (`docker-compose.prod.yml`, via `env_file`) |
| `.env.example` | template only (committed) |

**Rule:** never prefix secrets with `NEXT_PUBLIC_*`, otherwise they end up in the client bundle. Server-side keys
(`SUPABASE_SERVICE_ROLE_KEY`, `ZAI_API_KEY`) stay without a prefix.

### Deploy checklist

These seven variables are **mandatory** in production, not optional. If one is missing, the start aborts with a
message that names it (`src/server/env.ts`, checked at boot through `src/instrumentation.ts`):

| Variable | Why it is load-bearing |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Without Supabase no sign-in, no data |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ditto |
| `SUPABASE_SERVICE_ROLE_KEY` | Account deletion (`/api/account`) needs admin rights |
| `NEXT_PUBLIC_APP_URL` | Otherwise confirmation and reset emails link to `localhost:3000` |
| `API_KEY_ENCRYPTION_SECRET` | BYOK throws when saving an own key. At least 32 random characters: a shorter value or a placeholder aborts the start too |
| `UPSTASH_REDIS_REST_URL` | **Without Upstash, ALL API routes answer with 429** |
| `UPSTASH_REDIS_REST_TOKEN` | ditto |

In self-hosted mode (`SELF_HOSTED=1`, section "Self-hosting") the two `UPSTASH_*` are dropped: one process, the
rate limit counts in memory. The switch never applies on Vercel.

The Upstash point is the most unpleasant one: `src/server/security/rate-limit.ts` deliberately fails closed in
production instead of falling back to a limiter that limits nothing across several instances. The resulting 429
looks like a rate limit, not like missing configuration — hence the abort at startup instead of a silent
malfunction.

Without `ZAI_API_KEY`/`GEMINI_API_KEY` the app starts but warns: in production the chat then only answers accounts with
their own API key, in development it runs in stub mode and returns a demo reply.

Optional but useful for search: `GOOGLE_SITE_VERIFICATION` and `BING_SITE_VERIFICATION` (proof of ownership for
Search Console and Bing, see `.env.example`). In production both stay empty: `promptprinter.app` is a domain
property in Search Console, confirmed through a TXT record `google-site-verification=…` on the apex domain in
Vercel DNS. Do not delete this record, or the property loses its verification.

### Rotating the BYOK secret

`API_KEY_ENCRYPTION_SECRET` encrypts the keys that users store in the settings. An unreadable key makes that
account's chat fail (`getUserOverride()` reports `unreadable`), so the value must never simply change. A rotation
goes like this:

1. Generate a new secret (at least 32 random characters, command in `.env.example`).
2. In Vercel set `API_KEY_ENCRYPTION_SECRET_PREVIOUS` = old secret, `API_KEY_ENCRYPTION_SECRET` = new secret.
   Deploy. From now on the app reads keys under both secrets and writes only under the new one. A warning appears
   at startup as long as the rotation is open.
3. Run `scripts/rotate-byok-secret.mjs` as a dry run (without `--apply`): it counts the open rows. Writes nothing.
4. The same with `--apply`: re-encrypts these rows under the new secret. It writes only while the old ciphertext
   is still in the row (if a user saved again in the meantime, their value wins), and never prints a key or a
   secret.
5. Dry run again: it reports zero open rows.
6. Delete `API_KEY_ENCRYPTION_SECRET_PREVIOUS` in Vercel, deploy. **Only now is the old secret really invalid**;
   as long as the variable is there, it opens everything that has not been re-encrypted.

Rows that neither the old nor the new secret opens are reported by the script with exit 3 and the row ID. It never
deletes anything; the user has to enter the key again. The script deliberately reads the values only from the
environment, never from an `.env` file (call shown in the header comment), so that a rotation does not run against
the wrong database by accident.

**Format.** A stored value looks like this: `pp2.<kid>.<base64url(iv + tag + ciphertext)>`
(`src/server/security/crypto.ts`). The key is derived from the secret with HKDF, `kid` names the secret, and
`user_id|provider` go in as additional authenticated data: a value can only be opened in its own row. That is why
the start requires long randomness (length and placeholders in `src/server/env.ts`); there is no password KDF in
front any more.

**A value without `pp2.`** (base64, scrypt with a fixed salt, not bound to the row, the format before 2 November 2026) is opened by neither the app nor the script: the app reports the key as unreadable, the script names the
row with exit 3, and the user enters the key again. On 3 November 2026 there was no such row in production
(`user_api_keys` was empty), and the app writes only `pp2.`. A local stack with older rows behaves the same way:
save the key again in the settings. Without `API_KEY_ENCRYPTION_SECRET_PREVIOUS` the dry run is a pure check. The
test with real rows against Postgres and PostgREST is in `e2e/byok-rotation.spec.ts`.

## Docker

See [`DOCKER.md`](DOCKER.md): dev (hot reload, port 3000) and prod (standalone, port 3001), one command each.

## Design

See [`DESIGN.md`](DESIGN.md) (in German): token system, theme rules, component status.

## Quality

The full gate must be green before every commit:

```bash
npm run audit:gate && npm run typecheck && npm run lint && npm run test && npm run build
```

[CI](../.github/workflows/ci.yml) runs exactly the same chain on every pull request (the state after merging into
`main`) and on every push to `main`, one run per commit (#222). There the steps run side by side instead of one
after another: audit with type check and lint, the tests in four parts (`--shard`), the build. The job
"Typecheck · Lint · Test · Build" waits for all of them and is green only if all are green; it is the required
check for `main`, so its name stays. A branch without a PR has no run; to start one by hand: Actions, "CI", "Run
workflow". The smoke tests run separately in [`e2e.yml`](../.github/workflows/e2e.yml) (only when something
affected changes, plus weekly), `docker.yml` keeps the Docker path alive, and `audit.yml` checks the dependencies
daily (see "Daily audit" below). `audit:gate` is `npm audit --audit-level=high`, split by tree
(`scripts/audit-gate.mjs`): a finding in the shipped tree always blocks, one only in a development tool blocks
only if a patched version exists. There is no exception list.

`tests/guards/function-limits.test.ts` holds function length (100 lines without blank and comment lines),
complexity (15) and nesting (4) per function in `src/` and `cli/src/` as a ratchet: new findings and grown values
fail. Whoever shrinks, renames or moves a function rewrites the baseline:
`FUNCTION_BASELINE_WRITE=1 npx vitest run tests/guards/function-limits.test.ts` (PowerShell: first
`$env:FUNCTION_BASELINE_WRITE=1`, afterwards `Remove-Item Env:FUNCTION_BASELINE_WRITE`). The command writes grown
values too, the diff of the file shows them.

Component tests (`*.test.tsx`) run in the `vmThreads` pool. Whoever replaces `window.location` in one adds the file
to `replacesLocation` in `vitest.config.ts`, otherwise it fails with "Cannot redefine property: location".

### Dependencies (Dependabot)

[`.github/dependabot.yml`](../.github/dependabot.yml) proposes updates for npm and GitHub Actions on Mondays at
5 a.m. (Zurich): minor and patch together in **one** PR per ecosystem, each major on its own, at most 5 (npm) or
3 (Actions) open PRs. There is **no auto-merge**: every Dependabot PR goes through the same CI as any other (CI,
for changes to `package*.json` also E2E, plus a Vercel preview) and waits for a decision. None of these runs needs
a repository secret.

Dependabot does **not** see two versions:

- **Supabase CLI** (`2.119.0`): `version:` in `e2e.yml`, the same number in this file and in
  `e2e/support/env.ts`. Raising it means everywhere. `tests/guards/pinned-versions.test.ts` fails if they drift
  apart.
- **Playwright browsers**: follow the lockfile (cache key in `e2e.yml`), so the npm entry of `@playwright/test`.

**In the repository settings** (not code), under *Settings → Code security*, Dependabot alerts and "Dependabot
security updates" are turned on (as of 2026-11-28). GitHub therefore also opens a PR outside Monday as soon as an
advisory affects a dependency.

### Daily audit

`npm audit` ran only on pushes, so a new advisory turned the next, unrelated push red (23 Sep, 1 Oct, 6 Oct 2026). The workflow [`audit.yml`](../.github/workflows/audit.yml) runs the same gate as CI
(`node scripts/audit-gate.mjs`) daily at 4:37 UTC on `main` and finds a new advisory the same day. A scheduled run
colours no commit, so [`scripts/audit-issue.mjs`](../scripts/audit-issue.mjs) reports the result as a
**GitHub issue** (label `audit`, title "Audit: dependencies need a decision"):

- Audit failed (a blocking finding, registry unreachable, or the run never got as far as the audit): the issue is
  created **once**, every further failure adds a comment.
- Clean again: the issue is closed with a comment.

A finding **only in a development tool, without a patched version** (as of 2026-10-20: `braces` through
`eslint-config-next`) appears in the log as reported but not blocking and is not a failure, so no issue either:
there would be nothing to decide, and the issue would stay open until upstream catches up. It shows up in every
run of the gate, locally, in CI and in the daily audit. "Without a patched version" is detected from the
package's range in the report (`*`: every published version is affected).

On failure the run itself turns red (Actions overview) without colouring a commit. **To test the reporting path**
without a real finding: *Actions → Audit → Run workflow* with `simulate_failure` ticked (or
`gh workflow run audit.yml -f simulate_failure=true`). An issue marked as a simulation is created; close it by
hand afterwards. Start the run without the tick in the same way to see after a fix that the issue closes. The
workflow takes the Node version from `.nvmrc`.

### Node version

One major version for everything we test and ship: **Node 24**. Until 2026-10-06 production ran on 24 (Vercel)
while CI, E2E, Docker and `.nvmrc` were on 22, so what was shipped had never been tested.

Status according to the [official release schedule](https://github.com/nodejs/Release) (`schedule.json`), checked
on 2026-10-06: Node 24 is Active LTS until 2026-10-20, then Maintenance, with support until **2028-04-30**.
Node 22 has been in Maintenance only since 2025-10-21 (support until 2027-04-30), Node 20 has been end-of-life
since 2026-04-30. Node 26 becomes LTS on 2026-10-28, but according to its API Vercel only offers 24.x, 22.x and
20.x.

Where the version is stated (`tests/guards/node-version.test.ts` fails if one place differs):

| Place | Content |
|---|---|
| `.nvmrc` | `24`, the source of truth |
| `ci.yml`, `e2e.yml`, `audit.yml` | `setup-node` reads `.nvmrc` |
| `Dockerfile` | `node:24-alpine@sha256:…` in all three stages, the same digest |
| `package.json` | `engines.node` = `24.x`, and `@types/node` on `^24` |
| `.devcontainer/devcontainer.json` | `javascript-node:24` image for GitHub Codespaces |
| **Vercel project** | setting "Node.js Version" = `24.x` (**outside the repository, the test cannot check it**) |

Vercel reads `engines.node` from `package.json`, and that **overrides** the project setting. So the `engines` line,
which the test checks, is what counts. Setting the Vercel setting to the same version anyway avoids it silently
delivering something else if the `engines` line is ever deleted.

**Changing the major version:** raise `.nvmrc`, `engines.node`, the three `FROM` in the `Dockerfile`,
`docs/DOCKER.md` and `@types/node` (its major is blocked for Dependabot, see `dependabot.yml`), align the Vercel
setting, then run the gate, `npm run test:e2e` and a production deployment, and wait for `/api/health`.

**Updating the base image:** the digest in the `Dockerfile` does not pull in security updates of Node and Alpine
by itself; that is done by hand and on purpose. Read the new value
(`docker buildx imagetools inspect node:24-alpine`, the `Digest:` line of the index so that it applies to all
platforms), replace it in all three `FROM`, and the Docker workflow checks the image.

## Auth emails (own sending)

**Taken addresses:** sign-up says when an address already has an account. We accept that (#230) as long as
"Confirm email" is off: GoTrue then reports the case as an error, and a new address gets a session right away, so
it could not be hidden anyway. Sign-in, password reset and "resend" do not reveal it. If "Confirm email" is turned
on, this difference disappears too.

The app triggers two emails: the **confirmation** at sign-up (including "resend") and the **password reset**. Both
go through Supabase Auth, and without your own SMTP server through its default sending. That is not meant for
production ([Supabase docs](https://supabase.com/docs/guides/auth/auth-smtp), read on 2026-10-06):

- **Only addresses of the project's team.** Without your own SMTP, Supabase Auth refuses delivery to any other
  address ("Email address not authorized").
- A low limit that can change without notice.
- No promise about delivery or availability.

### Status (2026-10-06), and what of it is not proven

Proven (auth logs and `auth.users`, only counters read):

- **Sign-ups run without email.** A sign-up on 2026-10-05 was logged in immediately
  (`immediate_login_after_signup`), and for none of the 5 accounts was a confirmation ever triggered. So "Confirm
  email" is off in production. That is also a gap: whoever signs up with someone else's address does not have to
  own it. Turning it on only works once sending works (otherwise nobody can get into their account).
- **Password reset affects everyone outside the team.** Whoever forgets their password would not get the email as
  long as no own SMTP is configured.
- **The DNS zone of `promptprinter.app` is at Vercel** (`ns1/ns2.vercel-dns.com`) and carries **no MX, SPF, DKIM
  or DMARC**. The site's contact address is a Gmail address (`legal.ts`), so there is no mailbox under the domain.

**Not proven, only the dashboard shows it:** whether an own SMTP is configured (nothing in the repository or the
logs points to it), the templates that are there today, and the limits set there. To look them up (read only):

1. *Authentication → Emails → SMTP Settings*: the switch "Enable custom SMTP" (off = default sending), sender,
   host.
2. *Authentication → Rate Limits*: "Rate limit for sending emails".
3. *Authentication → Sign In / Providers → Email*: "Confirm email".
4. *Authentication → Emails → Templates*: text and link of "Confirm signup" and "Reset Password".
5. *Authentication → URL Configuration*: Site URL `https://promptprinter.app` (the mail templates build their
   links from it), the Redirect URLs contain `https://promptprinter.app/**` (without them Supabase ignores the
   `redirectTo` of the Google and GitHub sign-in and sends to the Site URL).

### Chosen: Resend (2026-10-15)

Instead of Brevo (the section below stays as an alternative), sending runs through **Resend**, because Kasum
already has an account there (Artemis Hebammen, Kazuvate). Status:

- **Domain** `promptprinter.app` in Resend, region **Ireland (eu-west-1)**, status "Verified". Resend created the
  DNS records itself through the Vercel connection: TXT `resend._domainkey` (DKIM) and the CNAMEs `send` and
  `rsend`. The `_dmarc` record (TXT `v=DMARC1; p=none;`, observe only, reject nothing) was created at Vercel by
  Claude on 2026-10-15 and read back against `ns1.vercel-dns.com`.
- **Supabase** (*Authentication → Emails → SMTP Settings*): host `smtp.resend.com`, port `465`, user `resend`,
  password = a Resend API key for this domain only (*Sending access*), sender `noreply@promptprinter.app`, name
  `PromptPrinter`. The limit stays at 30 emails per hour (according to its plan, Resend's free tier allows 100 a
  day).
- **Templates** from `supabase/templates/` pasted into the dashboard, as reported by Kasum. "Confirm signup" and
  "Reset Password" have been there since 2026-11-29 in the version that builds the link from the Site URL
  (verified in the dashboard).
- **Checked (2026-11-29):** a password reset with Kasum's own address; email, link and new password worked
  (according to Kasum).
- **Not proven:** delivery to an outside address. There was no such test (Kasum did not want one). "Confirm email"
  therefore stays **off**: turning it on without sending to outsiders ever having run would leave every new
  sign-up without access as soon as it gets stuck. To check: step 7 below (reset with an address outside the
  team), on errors the SQL from step 7 and *Logs* in Resend.
- **Privacy:** Resend (Plus Five Five, Inc., USA; sending from Ireland, the contract mainly provides for the USA,
  mail content kept for 30 days) is listed as a recipient in sections 2, 4, 5 and 6 of the privacy policy (as of
  2026-10-15). Whether the company is certified under the Data Privacy Framework is **not checked** and therefore
  not in the text; the transfer relies on the standard contractual clauses. Should be reviewed by a lawyer.

### Setting it up (Brevo)

Brevo is only the suggestion (French company, EU data storage by default, SMTP relay); **nothing is booked**.
Check the free-tier terms (300 emails a day according to third-party sources) on brevo.com yourself before
booking. Another provider only changes the values in steps 2 to 4.

1. **Create an account** at Brevo. The provider is a new processor: accept the data processing agreement, and the
   privacy text must be in place before the first send (draft in the vault, have it reviewed legally).
2. **Add the sender domain** `promptprinter.app` in Brevo (*Senders, Domains & Dedicated IPs → Domains*). Brevo
   then shows **three DNS records** ([Brevo's guide](https://help.brevo.com/hc/en-us/articles/12163873383186-Authenticate-your-domain-with-Brevo-Brevo-code-DKIM-DMARC)):

   | Record | Purpose | Value |
   |---|---|---|
   | TXT "Brevo code" | proves that the domain is yours | shown by Brevo |
   | DKIM (1 TXT or 2 CNAME) | signs every email | shown by Brevo |
   | TXT `_dmarc` | tells recipients what to do with unsigned email | Brevo suggests `v=DMARC1; p=none; rua=mailto:rua@dmarc.brevo.com` |

   **Do not guess or retype** the values: copy them from Brevo. Brevo does not list an SPF record as mandatory,
   and the domain has none today. DMARC with `p=none` only observes; move to `quarantine` only once the reports
   have been clean for a few weeks.

   **Where to enter them:** Vercel → *Domains* → `promptprinter.app` → *DNS Records* → *Add*, or
   `vercel dns add promptprinter.app <name> TXT "<value>"`. A TXT or CNAME record does not touch the website's A
   records. Then press "Authenticate" in Brevo and wait for the green tick. Sender:
   `noreply@promptprinter.app`, a sender in the domain **without a mailbox**. Replies go nowhere, and Supabase's
   SMTP form has no Reply-To. The templates therefore never ask for a reply, and the legal notice link in them
   leads to the contact address.
3. **SMTP access** in Brevo (*SMTP & API → SMTP*): host `smtp-relay.brevo.com`, port `587`, user = the SMTP login
   shown there, password = a newly generated **SMTP key**. The key belongs only in the Supabase dashboard, never
   in this repository, never in Vercel, never in a chat.
4. **Supabase** (*Authentication → Emails → SMTP Settings*): turn on "Enable custom SMTP"; host, port, user and
   password from step 3, sender address `noreply@promptprinter.app`, sender name `PromptPrinter`.
5. **Raise the limit** (*Authentication → Rate Limits → Rate limit for sending emails*): with your own SMTP,
   Supabase says a low limit applies at first (30 emails per hour). Set it to a value that fits Brevo's daily
   limit.
6. **Paste the templates** (*Authentication → Emails → Templates*). The source is the files in the repository;
   copy subject and text for each:

   | Template in the dashboard | File | Subject | Triggered by the app? |
   |---|---|---|---|
   | Confirm signup | `supabase/templates/confirmation.html` | Confirm your email address for PromptPrinter | yes |
   | Reset Password | `supabase/templates/recovery.html` | Reset your PromptPrinter password | yes |
   | Change Email Address | `supabase/templates/email_change.html` | Confirm your new email address | no (does not exist, the route does not redeem the link) |
   | Invite user | `supabase/templates/invite.html` | You've been invited to PromptPrinter | no (only through the dashboard) |

   The templates are in English like the website (since 2026-11-30); whoever changes them pastes them into the
   dashboard again.

   *Magic Link* and *Reauthentication* are triggered by neither app nor dashboard; their English default text
   stays as it is. **Every link in the templates goes through `/auth/callback`** (`token_hash` + `type`, no
   `ConfirmationURL`), because the route only knows this form and the PKCE `code`.

   **Every link is built firmly from the Site URL**
   (`{{ .SiteURL }}/auth/callback?…&next=…`), never from `{{ .RedirectTo }}`: whoever requests the email sets that
   value, and `/auth/v1/recover` is directly reachable with the anon key. A `token_hash` passed in there would
   stand before the real one, and whoever clicks would be signed in to someone else's account (#376). Check the
   Site URL before pasting (above, point 5): if it points elsewhere, all mail links lead there. The route also
   redeems no link with a duplicate `token_hash` or `type`, only the kinds of the templates without the email
   change (the app offers none), and always sends a reset link to "New password". Whoever sends their own link
   keeps the person who clicks signed in to the sender's account; with a reset link, the other address is shown
   there.

   `tests/guards/auth-mail-templates.test.ts` holds the files; **it does not see the dashboard**: whoever changes a
   file pastes it there again.

   **Why `token_hash` and not Supabase's `ConfirmationURL`:** the link works on every device (open the email on
   the phone, reset requested on the computer). The `ConfirmationURL` is a PKCE link and only works in the browser
   that requested the reset. The `token_hash` path always issues the sign-in method `otp` at GoTrue (not
   `recovery`), and the "New password" page (`src/features/auth/lib/recovery-session.ts`) therefore lets a fresh
   `otp` session (at most 10 minutes old) through. Until 2026-10-06 it did not: every reset through this template
   ended at an invalid-link message. `e2e/password-reset.spec.ts` found it. If the dashboard still holds the
   default template with `ConfirmationURL`, the reset keeps working (then only in the same browser).
7. **Check with a real sign-up and a real reset** (Kasum, with a mailbox that does not belong to the team):
   request a password reset, open the email in the inbox (not in spam?), set a new password, sign in. Then look
   for errors in the auth logs (read only):

   ```sql
   select timestamp, event_message from logs
   where source = 'auth_logs'
     and (event_message ilike '%smtp%' or event_message ilike '%authorized%'
          or event_message ilike '%rate%' or event_message ilike '%mail%')
   order by timestamp desc limit 30
   ```

   Look for: `Email address not authorized` (SMTP not active), `over_email_send_rate_limit` (limit from step 5),
   SMTP connection errors (wrong host, port or key). On the free tier the logs keep only one day.
8. **Only then** (and only if wanted): turn on "Confirm email". Then every new account gets the confirmation
   email, and the sign-up screen asks to check the inbox instead of signing in immediately.

## AI labelling (EU AI Act Art. 50)

As of 2026-10-17, legal audit R-9. **Not legal advice, and from secondary sources: I have read neither the code of
practice (10 June 2026) nor the Commission's guidelines (C(2026) 5054, 20 July 2026) in their wording.**

- **Para. 1 (a chatbot says that it is an AI):** done. "Finn is an AI and can make mistakes." is permanently shown
  below the input field (since 2026-09-28).
- **Para. 2 (mark output machine-readably):** applies since 2026-08-02; for systems that were on the market before
  that day, reports on the Digital Omnibus say **2026-12-02**. Whether PromptPrinter was on the market before,
  Kasum knows. Whether a chat that produces prompts as text falls under the exception for assistance with
  standard editing or no substantial change of the input is **open**: Finn produces new text from an idea, so the
  exception probably does not apply.
- **What is implemented** (`shared/lib/ai-marker.ts`): a first, machine-readable layer. The reply of `/api/chat`
  carries `x-ai-generated: true`; a downloaded Markdown reply starts with an HTML comment
  (`<!-- ai-generated: true; … -->`); an exported PDF carries the properties subject and keyword and "made with
  AI" at the bottom of every page.
- **What is not:** the watermark (there is no recognised method for plain text; the code asks for "at least two
  layers" and names no single method), a way to verify the origin (detection interface), and a marker in the
  copied text itself: an addition to the prompt would change the result in the other AI. Whether one layer is
  enough is open. If Z.ai has already marked the output itself, there is the question of who counts as the
  provider when a third-party model is integrated: my sources do not say that either.
- **Watch:** read the code and the guidelines in their wording (Commission, digital-strategy.ec.europa.eu), before
  2 December.

## Session cookie (decision: stays readable)

Supabase's session cookie is not `HttpOnly` and lives 400 days (default of `@supabase/ssr`). That stays, on
purpose:

- **HttpOnly breaks the app.** `createBrowserClient` reads the session from `document.cookie`, and 18 browser files
  use this client (OAuth sign-in, password change, chats, projects, files, prompts, settings, command palette).
  Without a readable cookie none of them would be signed in. Each of these accesses would first have to move
  behind a server route, file uploads behind signed URLs: a rebuild of its own.
- **A shorter `maxAge` alone protects little.** A stolen refresh token does not depend on the cookie in the
  attacker's browser, and a fixed maximum session length would need its own check on the server. Cost for real
  users: being signed out more often.
- **What limits the damage:** a CSP with nonce on the app routes, no raw HTML from Markdown, a fresh sign-in before
  deleting the account (`features/auth/lib/fresh-sign-in.ts`).

Production settings, read in the dashboard on 2026-11-02 (Authentication → Sessions), nothing changed:

| Setting | Value | Meaning |
|---|---|---|
| Time-box user sessions | 0 (never) | No maximum length, can only be changed on Supabase's Pro plan |
| Inactivity timeout | 0 (never) | No sign-out after inactivity, only changeable on Pro |
| Enforce single session per user | off | Several devices at once, only changeable on Pro |
| Access token expiry | 3600 seconds | A stolen access token is valid for at most one hour |
| Detect and revoke compromised refresh tokens | on | If an already rotated token is reused, Supabase revokes the session |
| Refresh token reuse interval | 10 seconds | For that long a rotated token still counts as the same operation (for tabs that refresh at the same time) |

So a session does not expire by itself. What ends it: signing out, deleting the account, or the reuse of a rotated
token, which shows up with a stolen token as soon as attacker and user both refresh it.

## Security log

Two levels, both only with the account's ID: never an address, a key or content. `redactContext` redacts by the
name of the field, `safeSecurityContext` (`src/server/security/security-log.ts`) additionally redacts addresses
and keys in the values.

| Action | Event | Where it is stored |
|---|---|---|
| Sign-in | `auth.sign_in_succeeded`, `auth.sign_in_failed` (reason: `invalid_credentials`, `throttled`, `other`) | Log |
| Sign-up | `auth.sign_up_succeeded`, `auth.sign_up_failed` (reason: `rejected`, `weak_password`) | Log |
| Password reset, resend confirmation | `auth.password_reset_requested`, `auth.confirmation_resent` | Log |
| Rejected access (401, 403, 404 on someone else's ID, 403 at a limit) | `access.denied`, with route and status, at a limit with `reason` (`attachment_storage`, `project_limit`), every tenth rejection | Log |
| Rate limit rejection | `rate_limit.rejected`, with scope and account, every tenth, never the address | Log |
| Own key saved, replaced, activated, removed | `api_key.saved`, `api_key.activated`, `api_key.removed` | Log and table |
| Consent for Z.ai given, withdrawn | `consent.zai_granted`, `consent.zai_withdrawn` | Log and table |
| Account deleted | `account.deleted` | Log and table |
| Terminal approved, denied, signed in, signed out | `cli.login_approved`, `cli.login_denied`, `cli.session_issued`, `cli.session_revoked` | Log and table |

Retention:

- **Log:** Vercel's runtime log, on the Hobby plan **one hour** ([Vercel, "Runtime Logs"](https://vercel.com/docs/logs/runtime), read on 2026-11-02). An attack pattern can be watched live there; after a day nothing is left.
  Sign-ins are also in Supabase Auth's own log, without any link to these entries.
- **Table `public.security_events`:** **180 days.** The job `prune-security-events` (pg_cron, daily 03:17 UTC)
  calls `prune_security_events()` and deletes only what is older. The table is append-only: `anon` and
  `authenticated` have no privilege, `service_role` may read and write but neither change nor delete. `user_id`
  deliberately has no foreign key: "account deleted" has to outlive the account; only this one ID remains until
  the period ends.

Looking into an incident (SQL editor in the dashboard):

```sql
select created_at, event, details from public.security_events
where user_id = '<account>' order by created_at desc;
```

To check whether the job runs: `select jobname, schedule, active from cron.job;` and
`select status, start_time from cron.job_run_details order by start_time desc limit 5;`.

There are no administrator actions in the app: `profiles.is_admin` only lifts limits, and changes to an account
happen in the Supabase dashboard. Not checked is operation on a real day: there is no staging, and the volume of
log lines is not measured.

## Health check

`/api/health` needs no sign-in and answers only `ok` (200) or `degraded` (503).

| Address | Checks | Who calls it |
|---|---|---|
| `/api/health` | the process is up and the mandatory variables are set, no network call | the container healthcheck (`docker-compose.prod.yml`), CI |
| `/api/health?deep=1` | the same, plus one query to the database and one ping to Redis (two seconds each) | an uptime monitor |

Point an uptime monitor at the second address: the first one stays `ok` while the database is paused or Redis is down.
The result of the deep check is reused for ten seconds per instance, so calling it in a loop adds no load. Which
service failed is only in the log (`health.dependency_unreachable`). Without Upstash (self-hosting) only the database
is queried.

## Terminal sign-in (decision: secure it, no token type of its own)

The terminal gets a real Supabase session; there is deliberately no own, narrowly limited token type (#228). Such a
token would take row-level security away from the routes as a second line, and self-minted tokens would bring a new
secret. The price: the token can do what the browser can. It is also valid directly at the Data API, at Storage
and at the auth server, not only at the chat; `tests/guards/bearer-routes.test.ts` only limits which routes of the
app read a bearer header.

Instead, the session is controllable:

| Measure | Where | What it does |
|---|---|---|
| Request details on `/cli` | `cli_device_requests`, `server/cli-login/request-context.ts` | Address, rough location (only on Vercel, from its headers), program, a note if the address differs from the browser's. Kept at most one day beyond the expiry of the request |
| List and single revocation | `cli_sessions`, `/api/cli/sessions`, settings | Every issued session is in the table. Revoking deletes the row in `auth.sessions`, and with it the refresh tokens. This only hits registered sessions, never a browser |
| Maximum age 30 days | `CLI_SESSION_MAX_AGE_MS`, `cli_sessions.expires_at` | Chat and `/api/cli/refresh` reject an older session and end it. The job `prune-cli-login` (pg_cron, hourly) ends expired sessions even if someone redeems the refresh token directly at Supabase |
| Bearer only for registered terminals | `api/chat/gate.ts` | The access token of a browser session does not count as a terminal at the chat |
| Log | `security_events` | `cli.login_approved`, `cli.login_denied`, `cli.session_issued`, `cli.session_revoked` (`via`: `terminal`, `settings`, `max_age`) |

Signing out (`/api/cli/logout`) first checks the token with the auth server and only then reads `cli_sessions`; a
session past its maximum age can sign out this way too.

What this does not do:

- **An access token already issued stays valid at the Data API until it expires, at most one hour** (production's
  access token expiry, see "Session cookie"). At the chat it is dead immediately, because `getUser()` asks the
  auth server. A signed token cannot be taken back.
- **Between two runs of the job**, an expired session can still be refreshed directly at Supabase for up to one
  hour.
- **The scope of the token stays the full one.** Whoever steals it has the browser's access until it is revoked.
  The help article says so too. To be decided again as soon as the terminal is to do more than chat, or a token is
  to live on other people's computers.

"Sign out" in the account menu calls `signOut()` with the default `global` and ends all sessions of the account,
including the terminals; the settings and the help article say so. A session issued before this table has no entry
and is rejected at the chat: sign in again.

## Sign-in: lockout per account

`/api/auth` locks an email address as soon as ten failed attempts are counted within a 15-minute window (from the
first failed attempt), until the window ends (`src/server/security/sign-in-throttle.ts`). Every attempt reserves
its slot before calling Supabase, so simultaneous attempts cannot get past the lock together; an attempt that does
not fail on wrong credentials gives it back. On top of that come Turnstile and the limit per IP.

**What this does not do.** The lock applies only to this route. Anyone can also reach Supabase Auth's password
grant (`/auth/v1/token?grant_type=password`) directly with the public anon key. Neither Turnstile nor the lock
applies there, only Supabase Auth's limit for `/auth/v1/token`: 1800 requests per hour per IP, bursts up to 30
([Supabase, "Production Checklist", Auth rate limits](https://supabase.com/docs/guides/deployment/going-into-prod)).
Even a single address therefore gets far more attempts there than the ten per quarter hour through `/api/auth`.
This cannot be closed in code:

| Way | What it needs | Status |
|---|---|---|
| Turn on CAPTCHA in Supabase Auth and pass the Turnstile token on to Supabase (`options.captchaToken`) instead of checking it in `/api/auth` | A dashboard setting and the switch `AUTH_CAPTCHA_VIA_SUPABASE` (a token can be redeemed only once, so only one side may check it) | **built, off**: steps below, Kasum flips it |
| A Password Verification Hook that enforces the per-account lock there too | Teams or Enterprise plan ([Supabase, "Auth Hooks"](https://supabase.com/docs/guides/auth/auth-hooks)) | not on Free |
| Tighten the limit for `/auth/v1/token` in the dashboard | A dashboard setting | rather harmful: the same limit applies to refreshing sessions, and `/api/auth` and the proxy (`src/proxy.ts`) talk to Supabase from Vercel's servers, so they share those addresses |

### Switching over: Supabase checks the CAPTCHA

`/api/auth` can pass the Turnstile token on to Supabase Auth instead of checking it itself
(`src/server/security/auth-captcha.ts`). Then Supabase requires the CAPTCHA on the direct path with the anon key
too, for password sign-in, sign-up, reset and resending the confirmation. All four run in this project only
through `/api/auth` and pass the token along; Supabase checks no CAPTCHA for OAuth, the second factor,
`/auth/callback` and the terminal sign-in (admin client). The switch is off until Kasum flips it:

1. **Vercel:** set the environment value `AUTH_CAPTCHA_VIA_SUPABASE` = `true` for Production, do **not** redeploy
   yet. A new value takes effect only with the next deployment. `TURNSTILE_SECRET` stays set (`server/env.ts`
   requires it next to the site key).
2. **Supabase dashboard,** project `ykcdbtmiuvntvysynhkx`: Authentication → Attack Protection → "Enable Captcha
   protection", provider Turnstile, as secret the same value as `TURNSTILE_SECRET` (Cloudflare → Turnstile → the
   widget of this site). Save. From now on sign-ins through the running version fail, because both want to redeem
   the token.
3. **Redeploy immediately** (Vercel → Deployments → latest production deployment → Redeploy). The gap from step 2
   lasts as long as the build, about a minute. This order because the reverse would leave a minute with no check
   at all.
4. **Check:** sign out in the browser, sign in, request a reset: both work. Then the direct path without a token,
   which must be rejected (400, message containing "captcha"):

   ```bash
   curl -s -X POST "https://ykcdbtmiuvntvysynhkx.supabase.co/auth/v1/token?grant_type=password" -H "apikey: <anon-key>" -H "content-type: application/json" -d '{"email":"test@example.com","password":"falsch-falsch"}'
   ```

   In Vercel's log, rejected tokens show up as `turnstile.rejected` with `reason: "supabase"`.
5. **Going back,** if something gets stuck: turn CAPTCHA off in Supabase, delete the value in Vercel, redeploy.
   Again in this order.

Afterwards set CLAUDE.md ("Auth") and this table to "on". The sentence that Supabase's own CAPTCHA stays off then
no longer holds; then only Supabase checks.

Until then, the password rules (at least ten characters, no common passwords; checked on the server only at
sign-up through `/api/auth`, on change only the browser checks, older accounts are not covered) and the optional
second factor protect.

## Changing the password

The app changes passwords only through the reset (`/reset-password`), and the "New password" page only lets a
session from a reset link through (`features/auth/lib/recovery-session.ts`). The write goes directly to Supabase
Auth (`updateUser`), though, which any session can call itself. The barrier there is two settings in the dashboard
under *Authentication → Sign In / Providers → Email* (#385). **Both have been on since 2026-11-29** (Kasum,
verified in the dashboard):

| Setting | Effect |
|---|---|
| "Secure password change" | A session older than 24 hours needs a code from an email to the account |
| "Require current password when updating" | Whoever has a password must supply the current one. Sessions from an email link are exempt (AMR `otp`, `magiclink`, `recovery`), so the reset keeps working |

**What stays open even then:** a session from an email link or the terminal sign-in (both `otp`) and an account
without a password (Google or GitHub only), as long as the session is younger than 24 hours. With a second factor,
the change additionally needs AAL2. Locally `supabase/config.toml` sets `secure_password_change = true`; the CLI
version of the tests (2.119.0) does not know the second setting yet.

## Second factor

Optional, TOTP through Supabase Auth (#237). TOTP is free on hosted projects and on by default
([Supabase, "Multi-Factor Authentication (TOTP)"](https://supabase.com/docs/guides/auth/auth-mfa/totp)). The
settings guide through the setup, sign-in asks for it (`/login/second-factor`), everything runs through
`/api/auth/mfa`.

| What | Behaviour with a factor set up | Where |
|---|---|---|
| Delete account | requires AAL2, in addition to the fresh sign-in | `api/account` |
| Save, switch, remove own keys | requires AAL2 | `api/settings/api-key` |
| Chat, export, projects and memory, sharing, test run, consent, terminal list | require AAL2 with the cookie; a registered terminal may chat at AAL1 | the routes, `server/supabase/second-factor-refusal.ts` |
| Approve a terminal | requires AAL2. Looking up and denying do not, they give nothing away | `api/cli/approve` |
| App pages | redirect to the verification, the target is kept | `server/supabase/middleware.ts` |
| Change password | Supabase Auth requires AAL2, `/reset-password/update` sends to the verification first | `app/(auth)/reset-password/update` |
| Set up a factor | **in the app** requires a fresh sign-in (ten minutes): a stolen cookie must not lock the owner out with someone else's factor. Applies only to this route, see below | `api/auth/mfa` |
| Turn the factor off, new recovery codes | **in the app** requires a code from the authenticator, not just an AAL2 session: the cookie is readable by scripts. Turning off applies only to this route, see below | `api/auth/mfa` |

**What this does not do.** Without the second verification a session still has AAL1. The app pages and every
route that takes the cookie and touches account data refuse it (`secondFactorRefusal`,
`app/api/second-factor.routes.test.ts` lists every route), but the Data API directly with the anon key does not: RLS
requires no AAL2, because terminal sessions always have AAL1 and would be locked out. So the password alone still
gives read access to one's own data, just not through the app. The help article says so too. To be decided again
if the second factor is to protect the whole account: then terminals need a path of their own.

**Fresh sign-in and code apply only in the app.** Supabase Auth itself accepts setting up, verifying and removing a
factor with the session alone (removing a verified factor with AAL2), and the session cookie is deliberately not
httpOnly. The last two rows of the table therefore protect the path through the app, not against someone who
already has the session. Closing that would only work with Supabase's MFA Verification Hook, which exists only
from the Teams plan; on Free it stays documented. The recovery codes are in their own table that only the server
writes, and new codes are only available through the route.

**Terminals.** A terminal session stays AAL1 even if the browser had AAL2 when approving. That is intended: if the
account has a second factor, Supabase Auth refuses a new password with AAL1, so a stolen terminal token cannot
take over that account (without a factor see "Changing the password"). The flip side: every TOTP verification
deletes all sessions of the account below AAL2 (`InvalidateSessionsWithAALLessThan` in Supabase Auth), including
the terminals. The help article and the settings say so.

**Way back if the device is lost:**

1. **Recovery code.** Setting up creates ten, visible once, stored only as hashes (`mfa_recovery_codes`,
   `server/security/recovery-codes.ts`). Sign in, choose the lost-device option, enter a code: the server removes
   the factor and the remaining codes and records it in the log (`mfa.recovery_used`). The code replaces the
   device, not the sign-in; password or OAuth provider are still needed. Checked in `e2e/mfa.spec.ts`. Supabase
   Auth ships its own codes only as a disabled experimental feature, hence the own table.
2. **Operator.** If the codes are gone too, there is the contact form. First check that the account belongs to the
   person asking: a reply from the account address, plus a reset link to that address that they redeem. Then in
   the SQL editor:

   ```sql
   delete from auth.mfa_factors where user_id = '<account>';
   delete from public.mfa_recovery_codes where user_id = '<account>';
   insert into public.security_events (event, user_id, details)
     values ('mfa.disabled', '<account>', '{"via": "operator"}');
   ```

**Limits.** `/api/auth/mfa` allows ten attempts in ten minutes per account and connection (IPv6 per /64), for the
six-digit codes and separately for the recovery codes. Deliberately no limit per account across all connections:
whoever knows the password would use it up from a few addresses and lock the owner out of the app until only the
way back that turns off the factor remains. Against guessing it would help little, because Supabase Auth also
accepts codes directly and limits `/auth/v1/factors/:id/verify` only per IP, to 15 requests per minute
([Supabase, "Production Checklist", Auth rate limits](https://supabase.com/docs/guides/deployment/going-into-prod));
the route's limit is tighter. Nobody has set up a factor on the production project yet: whether the switch is
really on there will only show at the first attempt; the dashboard (Authentication → Multi-Factor) states it.

**Own API keys.** Since migration 0060 the Data API can only read `user_api_keys` (without `encrypted_key`).
Writing, switching and removing only works through `api/settings/api-key`, which writes through
`src/server/byok.ts` with the service-role key and the `user_id` of the verified session. The AAL2 requirement in
the table above therefore applies on every path.

## Contact form

`/contact` has a form besides the email address (`ContactForm`, name optional, email, topic, message of 10 to 4000
characters). It is the second quick way of contact that the legal notice needs for visitors from Germany. It sends
to `POST /api/contact`; the route sends the message through `server/mail/resend.ts` to `LEGAL.email` (reply
address = the sender's) and **stores nothing**.

- **Setup:** create an API key in Resend with *Sending access* for `promptprinter.app`, enter it in Vercel as
  `RESEND_API_KEY` (Production), redeploy. Without the value the route answers with 503 and the email address in
  the text; the page stays usable.
- **Protection:** rate limit of 5 messages per hour and IP, **20 per day in total** (the Resend account is the same
  as for the auth emails, the free tier allows 100 a day: without the second limit a swarm could crowd out the
  reset links of real users), honeypot field `website`, Cloudflare's human check (`/contact` is in
  `thirdPartiesFor()`, the widget now lives in `shared/ui`).
- **Reporting path for illegal content (Digital Services Act, Art. 16):** the topic "Report illegal content" in the
  form (`CONTACT_TOPICS`, `report`). Only there does the route confirm receipt by email to the sender (Art. 16(4)),
  without repeating their message; for any other topic a confirmation to a typed-in address would be a way to send
  emails to third parties. If the confirmation fails, the report has arrived anyway (log entry
  `contact.ack_failed`). Kasum communicates the decision by hand.
- **Privacy:** sections 2 (contact form), 3, 4 (Cloudflare, Resend), 6 and `/cookies`. Whoever changes fields or
  stores the message anywhere updates the texts.
- **Not proven:** that an email arrives in the mailbox. Sending has never run against the real service (no key in
  development); the first test is a message of your own through the form.

## Limits per connection

What does not depend on the account is counted per connection: the rate limits without a signed-in account
(`rateLimitKey` without an account, such as sign-in, contact form, the terminal app's sign-in and read routes, and
opening shared prompts), the second-factor attempts per account and connection (`rateLimitKeyPerAddress`) and the
daily limit of the free allowance (`FREE_TRIAL_TURNS_PER_IP_DAY` in `src/server/free-trial.ts`, turns per
connection and UTC day across all accounts). The identifier is built by `clientAddressBucket` in
`src/server/security/rate-limit.ts`: the address from `clientIp` (on Vercel from the edge's headers, otherwise
according to `TRUSTED_PROXY_HOPS`, see [DOCKER.md](DOCKER.md)), IPv6 as its /64 (`addressBucket` in
`src/server/security/url-safety.ts`), `::ffff:a.b.c.d` like the IPv4 address. A connection usually gets a whole
/64: with the single address it would start over with every new one and could use up the free allowance's daily
budget for everyone else through new accounts. Whoever shares a /64 therefore also shares the counter. Turnstile
still gets the exact address.

**Not checked:** whether Vercel passes on visitors' IPv6 addresses for promptprinter.app. The tests
(`rate-limit.test.ts`, `free-trial.test.ts`) check the keys, not the edge.

## Limits per account

The browser writes to the database directly with the user's JWT, past the API routes and their rate limit. That is
why the limits are in the database (migration `*_account_ceilings.sql`, for changing saved prompts
`*_saved_prompts_ceiling_on_update.sql` with the function in the version from
`*_saved_prompts_ceiling_execute.sql`, for their versions `*_saved_prompt_versions.sql`), as triggers and in the
storage policy. They apply on every path, including the service-role client. The numbers are also in
`src/shared/lib/plans.ts`; `tests/guards/account-ceilings.test.ts` keeps both equal, and
`e2e/account-limits.spec.ts` checks the effect against the local stack.

| What | Limit per account | Applies to |
|---|---|---|
| Projects | 3 | everyone except admins (`effectiveLimits`). The trigger also exempts an old row with `plan = 'pro'`, `/api/projects` does not |
| Chats (`conversations`) | 10,000 rows | everyone |
| Messages (`messages`) | 50,000 rows, 50 MiB | everyone |
| Saved prompts (`saved_prompts`) | 5,000 rows, 20 MiB | everyone |
| Versions of saved prompts (`saved_prompt_versions`) | 20,000 rows, 40 MiB | everyone |
| File rows (`project_files`) | 500 rows | everyone |
| Objects in the bucket `project-files` | 500 objects, 100 MiB | everyone |

On top of that come the older limits per project (20 files, 25 MiB) and per account for chat attachments (the
route, `chat-limits.ts`).

**Why these numbers.** On 2026-11-02 the most active account in production had 89 messages (48 kB), 19 chats, 3
saved prompts and no files; the database was 13 MB. 50,000 messages are 40 a day for more than three years. With 3
projects, Free reaches at most 75 MiB of files. Rows alone are not enough: 50,000 messages of 40,000 characters
each would be 2 GB. Bytes are counted with `pg_column_size`, so the space used after compression.

Versions are counted only per account, not per prompt, and none is deleted (Kasum's decision, changelog
2026-11-21): 20,000 are four versions of each of the 5,000 possible prompts, 40 MiB twice the current versions.

**What they do not do.** An account uses at most about 125 MiB of database and 100 MiB of storage. With the quotas
of Supabase's free tier (500 MB, 1 GB), a few accounts are therefore enough to fill them; the limits only make it
more expensive. Sign-in with Turnstile and the rate limit stand in front. Usage is shown in the Supabase dashboard
under Organization → Usage; there is no alert for it.

**At the limit.** Existing data stays: the triggers run on insert, and for saved prompts also when a change to
`outputs` of an account happens (otherwise many small rows that grow afterwards would bring an account to about
1 GB). Even an account above a limit can read and delete everything, and creates again as soon as it is below; it
can change saved prompts again only below the byte limit, because old and new size cannot be measured the same way
in the database (comment in `*_saved_prompts_ceiling_on_update.sql`). At the version limit every change of the
text fails together with its version, and the text stays as it was; renaming still works because it creates no
version. The database answers with an error (`P0001`, "Obergrenze des Kontos erreicht" or "Projekt-Limit des
Plans erreicht", the German messages raised by the triggers), for files in the bucket with a policy error. The
interface shows the general error message of the respective place; there is deliberately no own text, because
normal use never hits it. Only `/api/projects` answers kindly beforehand. In the chat: if saving the question
fails, the route answers with 503 and returns the reservation; if only the reply no longer fits, it arrives in the
browser but is not saved.

**Edge cases.** Parallel inserts of one account are serialised by a lock (`pg_advisory_xact_lock`), so the limit
holds exactly. In the bucket this is not possible, because the size is only known after the upload: an upload can
exceed the bytes by at most one object (2 MiB), parallel uploads by one each. At the limit of 50,000 messages the
count costs about 8 ms per insert (measured locally).

**Whoever changes a number:** a new migration with `create or replace` or a new trigger, `ACCOUNT_CEILINGS` in
`plans.ts`, this section, and point the guard at the new file. The byte limit of saved prompts is in two triggers
(insert and update), change both. The version limit is in the trigger `saved_prompt_versions_account_ceiling`.

## Versions of saved prompts

Migration `0061_saved_prompt_versions.sql`. `saved_prompts.outputs` stays the current version; everything that
reads a saved prompt (list, sharing, developer export, `api/cli/prompts` for CLI and MCP) is unchanged. The history
is in `saved_prompt_versions`, the whole text per version.

| What | How |
|---|---|
| Who writes | only the database: the triggers `saved_prompts_version_log_insert` and `_update` (function `log_saved_prompt_versions()`, `security definer`) add a version after every insert and every change of `outputs->>'prompt'`. Renaming (`outputs.title`) and an update with the same text create none |
| Privileges | `authenticated` reads its own rows (policy `saved_prompt_versions_owner_select`), `service_role` reads everything; nobody has insert, update or delete. Restoring writes the old text back as the current version, and the trigger adds it as the newest version |
| Number | the prompt's highest number plus one, `unique (prompt_id, version)` |
| Deletion | only with the prompt or the account (foreign key `(prompt_id, user_id)` to `saved_prompts (id, user_id)`) |
| Existing data | every prompt present when the migration was applied gets version 1 with its text and its `created_at` |
| Limit | 20,000 versions, 40 MiB per account ("Limits per account") |

In addition, two references by which saving recognises a new version: `saved_prompts.conversation_id` (the chat it
was saved from) and `conversations.source_prompt_id` (the prompt a chat was created from with "Use as starting
point"). Both check in the policy that the parent row belongs to the same account, and both become empty when the
parent row is deleted (`on delete set null`). Emptying `source_prompt_id` does not reset
`conversations.updated_at`, otherwise the chats of a deleted prompt would jump to the top of the list.

In the interface: saving in the chat asks "As a new version" or "As a new prompt" as soon as there is a candidate
with different text (`src/server/prompt-version-target.ts`: last saved from this chat, otherwise the origin, for a
new chat `?from=`); the first turn of a chat from "Use as starting point" sends `fromPromptId`, and `openTurn` sets
`source_prompt_id` only for an own prompt. On the card: edit the text (`prompt-text-editor.tsx`), history from two
versions on with a word diff (`src/shared/lib/word-diff.ts`, Myers without a package, over lines for very many
changes) and restore (`prompt-history.tsx`). The card loads once per expansion whether the prompt is shared
(`src/features/prompts/hooks/use-share-status.ts`), the same state for sharing, editing and history. Editing,
restoring and "As a new version" in the chat check a new text for keys and personal details before writing, as
long as the prompt may be shared: a state that is still loading or could not be read counts as shared
(`src/shared/lib/prompt-share-status.ts`). The account export contains the history.

The title appears under `/shared/<token>` as the heading: renaming on the card checks a new title by the same rule
(`src/features/prompts/components/prompt-rename-field.tsx`, Enter only asks, only "Rename anyway" writes), and the
dialog before the first share checks title and text together.

The history loads only what is visible: when the card is expanded and after every new version the number of
versions (`head: true`, no rows; if it fails, a line with "Reload" is shown), on opening the numbers and times
(`VERSIONS_PAGE` per page) and the text of only the two compared versions. A loaded text stays in the card's
memory, because a version never changes. Restoring checks and writes exactly this loaded text; as long as it is
missing, there is nothing to restore.

`e2e/prompt-versions-db.spec.ts` checks the database against the local stack, `e2e/prompt-versions.spec.ts` the
interface; `tests/guards/migrations.test.ts` and `account-ceilings.test.ts` hold privileges, triggers and numbers.

## End-to-end tests

The unit tests check building blocks, not whether a signed-in user gets through the product. The smoke tests in
[`e2e/`](../e2e) operate the app in a real browser (Playwright, Chromium) against a **local Supabase stack**, never
against a hosted project.

### How to run them

Requirements: Docker and the Supabase CLI (version as in [`e2e.yml`](../.github/workflows/e2e.yml), currently
2.119.0).

```bash
supabase start          # builds the database anew from supabase/migrations/
npm run test:e2e        # starts its own dev server on port 3100
supabase stop           # afterwards (optional, --no-backup discards the data)
```

Without an installed CLI it also works like this (Windows, Git Bash):

```bash
export E2E_SUPABASE_CLI="npx --yes supabase@2.119.0"
npx --yes supabase@2.119.0 start
npm run test:e2e
```

Once: `npx playwright install chromium`. A single test:
`npx playwright test e2e/chat.spec.ts --project desktop`; with a browser window `--headed`; look at a failed run
with `npx playwright show-report`.

### What is checked

| File | Checks |
|---|---|
| `smoke.spec.ts` | the test server talks only to the local stack (no Supabase project, no Turnstile from `.env.local`), public pages answer, unknown ones are 404, the app is closed without sign-in |
| `accessibility.spec.ts` | axe (WCAG A and AA) on one page of every kind, public and signed in, at 320 and 1280 pixels: no violation, one `h1`, one `main`, no sideways scrolling; the mobile menu and a wide command with the keyboard. axe finds only part of the problems, whether a text is understandable stays a matter for people |
| `auth.spec.ts` | sign up, sign out, sign in through the forms, wrong password, a weak password is rejected by the server |
| `password-reset.spec.ts` | password reset through the **real email** (local inbox, Mailpit): template from `supabase/templates/`, link through `/auth/callback` with `token_hash`, the new password works, the old one does not, the link is valid only once |
| `chat.spec.ts` | send a question and get a reply, still there after a reload; regenerate a reply (old reply replaced, question once); a text attachment ends up in table AND storage, byte for byte; a free account sees the key hint before typing |
| `projects.spec.ts` | create a project, save instructions, upload a file, chat in the project, deleting cleans up rows and files in storage |
| `account.spec.ts` | data export (own data yes, others' and secrets no), language switch, delete account including files |
| `mobile.spec.ts` | phone size (Pixel 7): menu, chat, no page overflows |
| `byok-rotation.spec.ts` | `scripts/rotate-byok-secret.mjs` as its own process against real rows: rotation, a value without `pp2.` stays, swapped ciphertexts, no output of secrets |
| `account-deletion.spec.ts` | an account with an active own key can be deleted; deleting the active key makes the next one move up |
| `security-events.spec.ts` | security log: routes write into it, the browser cannot reach it, the server cannot rewrite anything, the 180 days apply |
| `cli-login.spec.ts` | terminal sign-in: code, approval, fetch once, chat by bearer, details on `/cli`, single revocation in the settings, maximum age, job in the database |
| `mfa.spec.ts` | second factor with real codes: set up, sign in with and without, the sensitive actions at AAL1, way back with a recovery code, password reset, interplay with terminals |
| `prompt-versions-db.spec.ts` | versions in the database, as `authenticated` through PostgREST: insert creates version 1, changing the text the next one, renaming none, restoring a new one; another account reads none, nobody writes one by hand (not the server either); chat on the prompt and origin on the chat only from one's own account; deleting takes the versions along and leaves the chat's `updated_at`; the limit by rows and bytes |
| `prompt-versions.spec.ts` | versions in the interface: saving twice in the same chat asks for the version, a chat from "Use as starting point" records its origin and offers its version, edit the text on the card, history with a word diff, restore as a new version, rename without a version |
| `saved-prompt-reuse.spec.ts` | reusing saved prompts: fill in placeholders on `/prompts` and on a shared link, "Use as starting point" in the global and the project chat (only into the input field, someone else's ID gives an empty chat), every export word for word against `shared/lib/prompt-export.ts`, `.prompt.md` as a download; sending happens only on your own click, exactly once |
| `project-brain.spec.ts` | project memory with an own key: unknown repo, analyse repo and file, state after reload, delete (GitHub and OpenAI as stand-ins) |
| `contact.spec.ts` | contact form: check in the browser, email to the operator, confirmation for a report, refusal by Resend |
| `command-palette.spec.ts` | command palette: Ctrl+K, find and open chats, projects and a saved prompt, start a new project, Escape, not under a dialog |
| `guide.spec.ts` | prompting guide: the chapter head is never under the website header including the water edge (loading, click in the sidebar, "Next", anchors, on the phone also not under the "Contents" bar), the bar collapses and stays collapsed on switching |

### What is deliberately NOT checked

- **A real AI reply.** No model provider is configured; the chat answers with the demo reply (stub mode, allowed
  only in development, which is why the test server runs in dev mode). No test checks that the reply is good. The
  project memory analysis answers with a stand-in.
- **Voice mode.** The Web Speech API is not reliably available in an automated Chromium, and there is no
  microphone.
- **Turnstile**, **Upstash/Redis**, the **confirmation email at sign-up**, **OAuth** (Google/GitHub). The local
  stack has the confirmation email turned off (`supabase/config.toml`), and according to the auth logs
  (2026-10-06) production runs without it too. The password reset email is checked, on the other hand
  (`password-reset.spec.ts`), **but not** what template or SMTP is in the production dashboard.
- **The production build.** `next start` refuses the stub chat, so the dev server runs here. A small run of its own
  checks the production build (next section), not the chat there.
- **Load, other browsers, screen readers.** Chromium only, one user. The keyboard is checked in the mobile menu, a wide
  command and the show-password button, not on every page.
- **fr/it/es.** The tests run in the app in German (every signed-in context sets the cookie `pp-locale=de`), the
  sign-in pages before that are English, and the language switch is only tested to English.

### Browser test against the production build

The smoke tests run in development mode. A different Content Security Policy applies there (`'unsafe-eval'` is
allowed), and neither the built bundle nor the statically served page tree runs. A mistake in the policy makes all
public pages empty exactly there (2026-08-05, comment in `src/server/security/csp.ts`) and used to be noticed only
by the first real visitors (#220). `e2e/prod/produktion.spec.ts` therefore runs `next build` and `next start` with
`NODE_ENV=production` and opens the pages in Chromium; workflow
[`e2e-prod.yml`](../.github/workflows/e2e-prod.yml), a run of its own next to `e2e.yml`.

```bash
supabase start
npm run test:e2e:prod            # builds itself, a few minutes
E2E_PROD_SKIP_BUILD=1 npm run test:e2e:prod   # only repeat, the last build counts
```

The run overwrites `.next`: stop a dev server in the same folder first. Port 3101 (`E2E_PROD_PORT`), next to the
smoke tests' dev server on 3100.

| Check | Content |
|---|---|
| Public pages (`/`, `/login`, `/signup`, `/reset-password`, `/pricing`, `/docs`, `/skill`, `/compare`, `/about`, a 404 page) | reply with the static policy (`'unsafe-inline'`, no nonce, **no** `'unsafe-eval'`, `script-src-attr 'none'`), HSTS and the other headers from `next.config.ts`, no `securitypolicyviolation`, no console errors, no failed request |
| Hydration | the navigation menu opens at phone size (`/`, `/pricing`, `/docs`): it only reacts if Next's hydration scripts ran. On the sign-in pages, which deliberately stay on `'unsafe-inline'` (#238): the button on the password field (`/login`, `/signup`), the address check in the form (`/reset-password`). Turnstile does not load here, the environment has no site key |
| `/api/health` | `ok`: the start in production (`env.ts`) got through with the documented mandatory variables |
| `/chats/new` signed in | nonce policy without `'unsafe-inline'`; every inline script carries exactly this nonce; the input reacts; an injected inline script without a nonce does **not** run and is reported (counter-check, so that the listener is not silent because it sees nothing any more) |

Two exceptions in the console check, both with a reason in the test: the prefetch of an app page whose redirect to
`/login` the browser rewrites to https because of `upgrade-insecure-requests` (only on the http address of the
tests), and an aborted prefetch of the same server (`_rsc=`, `ERR_ABORTED`). There is none for `/_vercel/…`: Speed
Insights loads only on Vercel, a request there would be a 404 under `next start` and therefore a finding. Sign-in
goes through cookies that the test writes itself with `@supabase/ssr`, not through `/api/auth`: in production the
test lacks a real Upstash, and the rate limit then answers with 429.

**Counter-checked on 2026-11-01** (errors built in each time, rebuilt, the test turned red, source restored): the
nonce left out in `(app)/layout.tsx` (the app page test fails on the inline script without a nonce), and
`isAppPath()` made always true, so that every page gets the strict policy (eleven of the twelve public page tests
fail: wrong policy and a menu that does not open).

### How close the local stack is to production

Measured on 2026-10-05: after `supabase start`, columns, policies, RLS state, indexes, buckets and table and column
privileges for `anon` and `authenticated` match the production database (hash over the sorted list, same number of
rows). The only differences are known:

- Migration 0043 is not yet applied in production (the table `subscriptions` and the column
  `profiles.stripe_customer_id` still exist there).
- `public.rls_auto_enable()` is created by Supabase only on hosted projects.
- Migration 0046 (`set_active_byok_provider` no longer for `anon`) is also still open there.

Two changes to the repository were needed for this, and both are intentional:

1. **`0003_harden_functions.sql`** assumed a `REVOKE` on `rls_auto_enable()`, which does not exist locally: the
   schema could not be rebuilt from the repository. The `REVOKE` is now conditional (`to_regprocedure`), the effect
   on a hosted project is unchanged.
2. **`supabase/roles.sql`** takes away the automatic privileges of `anon` and `authenticated` on newly created
   tables (`alter default privileges`). The local stack grants them by itself, production does not. Without this
   file a forgotten `GRANT` in a migration would never show up locally and would be a "permission denied" in
   production: exactly the error that 0002 once fixed.

### Safeguards

- `e2e/support/env.ts` refuses every database address except `127.0.0.1` and `localhost`. The tests create and
  delete accounts.
- The test server gets its environment entirely from the test: every variable from `.env.example` (plus those named
  in `env.ts` that are missing there or that the OpenAI SDK reads itself) is set to empty and thereby overrides the
  real `.env.local`; only what `e2e/support/env.ts` names is set (`tests/guards/e2e-env.test.ts` reports a variable
  that the code reads and that is missing from the template). `smoke.spec.ts` checks this on values that are really
  there.
- The test server never reaches GitHub, OpenAI or Resend: `node --require e2e/support/outbound-fakes.cjs` answers
  their requests with the stand-ins from `e2e/support/fakes.cjs` (checked against the app's code in
  `tests/guards/e2e-fakes.test.ts`). What the server sent is written per run to a file in the temp folder.
- The test server runs on port 3100 and never on an already running server (`reuseExistingServer: false`), so that
  no dev server with real credentials replaces it.

### New test, new migration

A new test gets its account from `support/fixtures.ts` (`signedIn`, `makeAdmin` for the chat) and cleans it up
itself. A new migration needs nothing: `supabase start` applies it, and if it lacks a `GRANT`, it shows up here.
The tests were counter-checked once by building one error into the app each time (deleting a project without
cleaning storage, export with an internal path, the barrier against weak passwords off): each turned exactly the
responsible test red.

### Database types

`npm run typecheck` checks the column names of all queries against `src/shared/supabase/database.types.ts`. The
file is generated, never change it by hand. Rewrite it after every migration, with the local stack running and from
Bash (PowerShell would write UTF-16):

```bash
npx --yes supabase@2.119.0 gen types typescript --local --schema public > src/shared/supabase/database.types.ts
```

The CLI version is the same as in `e2e.yml`, where a step compares the file with the schema from the migrations.
`tests/guards/supabase-types.test.ts` forbids `.maybeSingle<T>()` and its relatives, because they replace the
detected row type. Two places that carry table and column as data are not checked: `server/account-export.ts` and
`accountsWithRows` in `server/activation-funnel.ts`; there the type checks only the table name. After rewriting, a
new table with `user_id` needs a section in the data export or a reason in `EXPORT_EXCLUDED_TABLES`
(`server/account-export.ts`): `tests/guards/account-export-coverage.test.ts` reads the tables from this file and
otherwise fails.

## Test coverage

`npm run test:coverage` runs the same tests as `npm run test` with the V8 provider (`@vitest/coverage-v8`, block
`coverage` in `vitest.config.ts`), writes `coverage/` (gitignored) and then a table per directory
(`scripts/coverage-summary.mjs`, computed from hits and totals, not from averages). `include` is `src/**`, so that
files that no test loads count too. A run takes a good three minutes. Below the table are the number and list of
files at 0% of statements.

**A measurement, not a barrier (#221).** There are no `thresholds`; CI never turns red because of a number. The job
`coverage` in `ci.yml` runs next to `verify` (no longer wait), its steps may fail, the report is kept for 14 days
as the artifact `coverage` on the run, and the table is in its summary. A ratchet (branches per directory not below
the baseline minus 2 points) is the next stage and Kasum's decision; the baseline is recorded here so that it can
exist.

**Baseline of 2026-11-01** (240 test files, 3,465 tests, Windows, commit `fd9e84d` plus this change):

| Directory | Files | Lines | Statements | Branches | Functions |
|---|---:|---:|---:|---:|---:|
| `src/server/` | 59 | 92.5% | 91.0% | 87.8% | 90.4% |
| `src/app/api/` | 20 | 95.4% | 94.5% | 90.9% | 94.6% |
| `src/app/` (pages, without api) | 78 | 24.7% | 24.4% | 9.5% | 15.5% |
| `src/features/` | 114 | 82.0% | 79.3% | 74.2% | 78.7% |
| `src/shared/` | 80 | 90.8% | 90.2% | 86.6% | 85.9% |
| `src/shell/` | 13 | 86.9% | 84.8% | 80.7% | 76.6% |
| Rest (`middleware.ts`, now `proxy.ts`, and `instrumentation.ts`) | 2 | 70.6% | 63.2% | 66.7% | 33.3% |
| **Total** | 366 | 83.1% | 81.6% | 77.0% | 76.6% |

What the numbers say and what they do not:

- For the areas that carry money, secrets and rate limiting, the baseline is high (`src/server/` 87.8%,
  `src/app/api/` 90.9% of branches). The pages under `src/app/` are barely reached by Vitest (branches 9.5%): they
  run in the browser smoke tests, which this measurement does not see.
- Thinnest in `src/server/`: `project.ts` (0 of 15 branches), `session.ts` (0 of 10) and `cli-login/store.ts`
  (0 of 20) run only mocked or through the browser tests; no Vitest test executes them.
- The three most complex functions (issue #221): `run-chat-turn.ts` 23 of 26 branches (cut smaller since the
  rebuild of 2026-11-01), webhook route 56 of 63, memory route 42 of 48. Which branches are missing is shown by
  `vitest run --coverage` with the reporter `html` (`--coverage.reporter=html`, then `coverage/index.html`); taking
  them up as individual tasks is the next step, but not done yet.
- V8 measures branches from the runtime's block coverage, not from the source. One or two points of difference
  between two runs are not a finding (how much they vary has not been measured); a directory that drops by ten is.

## Project structure

Details and layer rules: [CLAUDE.md](../CLAUDE.md) (in German).

```
src/
  app/            routing ONLY. (marketing) = public, (app) = signed in,
                  (auth) = login/signup, api/ = route handlers.
  features/       vertical slices, each with components/ hooks/ lib/:
                  auth · chat · marketing · projects · prompts · settings
  shell/          app frame (sidebar, mobile nav, command palette)
  server/         never in the browser (`import "server-only"`): security/, brain/,
                  http/, supabase/, llm/, env.ts, byok.ts
  shared/         usable everywhere: ui/ brand/ motion/ providers/ lib/
tests/
  guards/         repo-wide invariants (contrast, layer boundaries, routes, SEO, …)
supabase/
  migrations/     SQL schema (RLS, grants, hardened functions)
```

## Project memory (AI Project Brain)

A project can carry files (README, `package.json`, lockfile, `tsconfig`, `next.config`, SQL, API docs,
screenshots) and a public GitHub repository. Analyse them once, and PromptPrinter then knows the framework,
language, architecture, database, design system, coding style and conventions — every chat of the project carries
that along automatically, and the stack never has to be explained again.

The core is the economics behind it: before, the raw files went into the system prompt again on *every* chat turn,
so that the model derived the stack anew each time. Now that happens once, and what travels along is a block of
2500 characters. The file budget thereby drops from 12,000 to 6,000 characters — on balance less context per turn
with more knowledge.

- Analysis: [`src/server/brain/`](../src/server/brain) (GitHub import, distillation)
- Source collection: [`src/features/projects/lib/brain-sources.ts`](../src/features/projects/lib/brain-sources.ts)
- Injection: [`src/features/projects/lib/project-context.ts`](../src/features/projects/lib/project-context.ts)
- Route: `POST/DELETE /api/projects/[id]/brain`
- Table: `project_brains` (migration 0037), deliberately with a `select` grant only — writing happens exclusively
  on the server, otherwise anyone could write their own "analysed" result from the browser console.

**GitHub quota and `GITHUB_TOKEN`.** The import needs two requests to `api.github.com` per analysis (metadata, file
tree); the file contents come from the raw CDN and do not count. Without a token the limit is 60 requests per hour
and IP, so 30 analyses, and on a shared server IP all users share it (measured on 2026-10-05 against
`octocat/Hello-World` and this repository: two counting requests per import, the ten to fourteen raw requests
without an `x-ratelimit` header). With a token without scopes it is 5000 per hour (GitHub → Settings → Developer
settings → Fine-grained tokens, public repositories only, no permissions), set as `GITHUB_TOKEN`.

Whether it takes effect in production is in the log: every request to `api.github.com` writes
`brain.github_quota` with `authenticated`, `limit` and `remaining` (never the token itself). With a token it says
`limit: 5000`, without one `limit: 60`. If the quota is used up, `brain.github_rate_limited` is logged as a warning
in addition (goes to the alert webhook if one is set).

**No embeddings, and that is a decision, not a backlog.** The memory is a distilled artifact of about 2 KB that
travels along in full on every turn anyway: there is nothing to *find*, so nothing to retrieve. The raw sources are
capped at 20 files plus 14 repo files and are read once at analysis time, not searched per turn. pgvector would
cost an extension, an embedding provider (none of the four wired providers is connected for it), a chunking
pipeline and retrieval latency per turn, for a corpus that fits fully into the budget. **Only then reassess,** when
a project is to carry sources that can *no longer* be distilled completely (whole codebases instead of manifests,
or chat histories as a searchable archive). (Decision of 2026-08-03, wording in the
[changelog](CHANGELOG-2026.md), block "Projekt-Gedächtnis", in German.)

## Provider outage (failover to Gemini)

If Z.ai is down for longer, the chat is dead for everyone without an own key if nothing switches over. With
**both** server keys (`ZAI_API_KEY` and `GEMINI_API_KEY`),
[`src/server/llm-failover.ts`](../src/server/llm-failover.ts) does that. Without `GEMINI_API_KEY` everything stays
as before.

**When it switches.** Only after the three attempts of `llm-retry.ts`, only on an outage (network drop,
408/425/5xx, 429 without a credit message, or 30 seconds without a first piece of text), never on
400/401/403/404/422, an empty reply or used-up credit (someone should see that, not be silently redirected to a
more expensive bill), never on a turn with an own key (BYOK), and for a stream only as long as no piece of text has
reached the user.

**Circuit breaker.** Three failed turns in a row within two minutes open it (Redis, applies to all instances). Then
turns go straight to Gemini for 60 seconds instead of running three times against the dead provider first. After
that one turn tries Z.ai again: if it succeeds, the breaker is closed; if it fails, it is open again immediately.
If Redis fails, it counts as closed (Z.ai first, as before).

**Costs.** According to the price overview (as of 2026-09-03), `gemini-3.5-flash` costs $1.50/$9.00 per million
tokens versus $0.20/$1.10 for `glm-4.5-air`, so about eight times as much: a turn with 6k in and 1.5k out is about
$0.0225 instead of $0.0029. Hence an own daily budget (`LLM_FAILOVER_DAILY_CALLS`, default 200 turns, about
$4.50). Every turn also still counts once against `LLM_DAILY_CALL_BUDGET`. Once the failover budget is used up, no
more turns run on Gemini.

**Privacy.** During an outage, messages, attachments and project files go to Google. The key must therefore come
from a project with **billing enabled**: on the free tier Google may use prompts to improve its products, on the
paid tier it may not (as of the Gemini API terms of 2026-04-28: in the EEA, Switzerland and the UK the rules of the
paid tier apply to all services, including the free quota; elsewhere they do not). **Since 2026-10-17 the privacy
policy no longer names Gemini as a fallback provider**, because there is no `GEMINI_API_KEY` and the failover is
off. Whoever sets the key again first adds Google Gemini (Google Ireland Ltd. / Google LLC) to section 4 (own
entry) and section 5 (USA list), otherwise the text is wrong. Wording of the earlier entry: git history of
`datenschutz/page.tsx`, state of 2026-10-15. Whether the wording covers all cases (attachments, project files)
should be reviewed by a lawyer.

**What you see in the log.** `llm.retry` (every retry), `llm.failover` (warning, goes to the alert webhook: `from`,
`to`, `reason`, `attempts`), `llm.breaker_open` (warning) and `llm.breaker_closed`,
`spend_guard.failover_budget_exhausted` (warning). `chat.turn` and `chat.turn_failed` carry the provider the turn
REALLY ran on (`provider`).

**Time limit.** Every reply stream has three limits, even without a Gemini key. Per attempt: until the first piece
of text (Z.ai 30 seconds, `ZAI_FIRST_CHUNK_TIMEOUT_MS` in `llm/zai.ts`; own endpoint 60; the SDK paths to
Anthropic, OpenAI and Gemini 90, `llm/chat.ts`), then 45 seconds of idle time, reset with every piece of text. Per
turn, across retries, waits and the switch to Gemini: 270 seconds (`turnDeadline` in `llm/http.ts`), and at the
latest 285 seconds after the request started, before the route's `maxDuration` (300 seconds).
`LLM_STREAM_IDLE_TIMEOUT_MS` and `LLM_STREAM_TOTAL_TIMEOUT_MS` change idle time and total limit, the total limit
only up to 285 seconds. If a deadline passes, the turn ends with an error that the route reports and after which it
cleans up.

**Finish reason.** Every path evaluates why a stream ends (`llm/finish.ts`). If the reply is cut at the output
limit or ended without completion (for Z.ai and the SDKs without a finish reason, for other endpoints without
`finish_reason` and without `[DONE]`), it stays, `done` carries `truncated`, and the chat shows "Cut off" on it
until the page is reloaded. A content filter or an error that the provider reports in the stream ends like any
failure: nothing is saved, the free turn and the daily budget go back. A `network_error` from Z.ai before the first
word counts as an outage (new attempt, then failover).

**Activating.** Set `GEMINI_API_KEY` (paid tier) in Vercel and redeploy. Without a key the code does nothing. It is
tested with simulated outages (`llm-failover.test.ts`, `llm.test.ts`), **not** against the real Gemini service.

## Attachments in the chat

A "+" in the composer attaches photos (PNG, JPG, WebP) and text, code or configuration files to a message, up to
four. The attachments stay in the chat and go along again with later replies as far as they fit the model budget.

- Limits in one place: [`src/shared/lib/chat-limits.ts`](../src/shared/lib/chat-limits.ts)
- Check, store, look up: [`src/features/chat/lib/attachment-store.ts`](../src/features/chat/lib/attachment-store.ts)
- Photos without metadata: [`image-metadata.ts`](../src/features/chat/lib/image-metadata.ts) removes Exif (location,
  device, time), XMP, IPTC, comments and everything after the end of the image without re-encoding: in the browser
  before upload (`prepare-attachment.ts`) and on the server before saving (`attachment-validation.ts`). What stays
  is on an allow list (colour profile, transparency, animation, pixel density), for JPEG only the rotation from
  Exif. What cannot be parsed completely is re-encoded by the browser through the canvas, and the server rejects
  it. Photos saved earlier still carry their metadata (changelog 2026-11-26). Test images with GPS data:
  `tests/support/images/`, created with the `sharp` that Next ships.
- What reaches the model (budget, truncation): [`attachment-model.ts`](../src/features/chat/lib/attachment-model.ts),
  [`model-history.ts`](../src/features/chat/lib/model-history.ts)
- Table `message_attachments` and private bucket `chat-attachments`: **migration 0045**. The bucket deliberately has
  **no insert policy**; writing happens only in `/api/chat` through the service-role client, after magic bytes,
  encoding, sizes and the storage quota (100 MB per account) have been checked. The quota counts the objects in the
  account's folder (**migration 0063**), including those without a row: they take up space until they are gone
  (below).
- **Order when deploying: apply migration 0045 first, then the code.** If the code runs without the migration, the
  chat continues (history without attachments), but every message WITH an attachment fails to save.
- Z.ai: a turn whose history contains an image runs on the vision model (`ZAI_VISION_MODEL`, default `glm-4.6v`)
  instead of `glm-4.5-air`. More expensive, but only for turns with an image.
- Orphaned objects in the bucket (a cleanup step that failed after deleting):
  `node scripts/reconcile-project-files-storage.mjs --bucket=chat-attachments`, see "Orphaned files in storage".

## Orphaned files in storage

Storage objects do not cascade with their row. Whoever deletes rows (a chat, a project, an account, replaced
messages) removes the objects only afterwards and never lets that block: if this step fails, an object without a
row stays in the bucket. That costs storage, nothing else; the buckets are private. When an account is deleted, the
route clears the account's folders in both buckets completely, including objects without a row. What does not get
through is logged as `account.*_cleanup_partial` or `account.*_cleanup_failed`; the route deletes the account
first and removes the files afterwards, so an error there only leaves objects behind, never an account without its
files.

[`scripts/reconcile-project-files-storage.mjs`](../scripts/reconcile-project-files-storage.mjs) finds them and
removes them on request. It reads the service-role access from `.env.local`, otherwise `.env`: if the values there
point to production, it runs against production.

| Call | Effect |
|---|---|
| `node scripts/reconcile-project-files-storage.mjs` | lists orphaned objects in `project-files` (against `project_files`) |
| `node scripts/reconcile-project-files-storage.mjs --bucket=chat-attachments` | the same for `chat-attachments` (against `message_attachments`) |
| `… --delete` | then removes the orphaned objects that are older than one hour |

- **Read completely.** Bucket and table are read page by page: Storage returns 100 entries without a setting,
  PostgREST at most 1000 rows. Folders have `id` null in `list()`, and the script descends into each.
- **Abort instead of guessing.** If the database counts different rows than were read, or a row points to one of
  the orphans right before deleting after all, one list was incomplete (rows were added or removed during the run):
  exit 2, nothing deleted, run again later.
- **Never fresh objects.** What is younger than one hour or has no timestamp is only listed: on upload the object
  comes first, then the row.
- **Exit:** 0 done, 1 error (wrong call, reading or deleting failed), 2 aborted.
- Node reports `MODULE_TYPELESS_PACKAGE_JSON` once at start: the script loads `src/shared/lib/storage-cleanup.ts`
  without a bundler. A notice, not an error.
- **Not covered:** the bucket `avatars`. It has no table with paths, nothing can be uploaded there any more
  (migration 0048), and deleting an account removes `{uid}/avatar` too.
- Checked against a mock of the client (`tests/scripts/reconcile-project-files-storage.test.ts`), not against a
  real bucket.

## Backups

`scripts/backup/` writes one encrypted file with the database and the storage files, and restores it into an empty
Supabase project. It runs every night from a **private** GitHub repository: in a public one, anybody could download the
artifact and read the logs.

**In a backup:** every table in `public`, the accounts (`auth.users`, `auth.identities`, `auth.mfa_factors`, so
passwords and the second factor keep working) and all storage files. The schema is not restored from the backup but
from `supabase/migrations/`.

**Not in a backup**, keep these somewhere else:

- The environment variables in Vercel, above all `API_KEY_ENCRYPTION_SECRET`: without the same value the stored API
  keys cannot be read.
- Dashboard settings in Supabase: auth settings, SMTP, mail templates, providers.
- Sessions (everybody signs in again, the terminal app too).

The file is encrypted with a public key. Only the private key opens it, and it is stored neither in a repository nor at
GitHub. **Losing the private key means losing every backup.**

A backup holds personal data. What somebody deletes stays in the copies until the last one holding it expires, at most
30 days.

### Setting it up

1. Create the key pair. Put the private key into a password manager, then delete that file.
   `BACKUP_KEY_PASSPHRASE` adds a passphrase to it.

   ```
   node scripts/backup/keygen.mjs
   ```

2. Create a private repository and copy `scripts/backup/workflow.yml` into it as `.github/workflows/backup.yml`.
   Replace `REPLACE_WITH_COMMIT_SHA` with the full SHA of a commit on `main` of this repository. A newer version of
   the scripts runs only after you change that line.
3. In that repository, under Settings, Secrets and variables, Actions:

   | Name | Kind | Value |
   | --- | --- | --- |
   | `BACKUP_DATABASE_URL` | variable | The **session pooler** connection string (port 5432), with `[YOUR-PASSWORD]` left in |
   | `BACKUP_SUPABASE_URL` | variable | `https://<ref>.supabase.co` |
   | `BACKUP_PUBLIC_KEY` | variable | The content of the public key file |
   | `BACKUP_DATABASE_PASSWORD` | secret | The database password |
   | `BACKUP_SUPABASE_SECRET_KEY` | secret | A secret (service role) key |

   The direct database host is IPv6 only on the free plan and GitHub runners cannot reach it, hence the pooler.
4. Start the workflow once by hand and restore its artifact locally (below). A backup nobody has restored is not
   proven.

The run prints counts only, no names and no content. It fails without accounts in the dump, and it ends red (with the
backup still uploaded) when the database lists a file that storage no longer has. GitHub keeps each artifact for 30
days. A private repository on the free plan includes a limited number of Actions minutes and 500 MB of artifact
storage, enough for 30 nights of up to about 16 MB each.

### Restoring

Needs Docker (`pg_dump` and `psql` run from a pinned `postgres` image) and Node.

1. Download the artifact of a run and unzip it.
2. Create a new Supabase project (Postgres 17) and apply the schema: `supabase link --project-ref <ref>`, then
   `supabase db push`.
3. Set `RESTORE_DATABASE_URL`, `RESTORE_DATABASE_PASSWORD`, `RESTORE_SUPABASE_URL` and
   `RESTORE_SUPABASE_SECRET_KEY` for the **new** project (and `RESTORE_KEY_PASSPHRASE` if the key has one), then run:

   ```
   node scripts/backup/restore.mjs <file.ppbak> --key <private.pem>
   ```

   It refuses a target that already holds data, writes the database in one transaction, compares the row counts and
   checks every uploaded file against its checksum.
4. Point Vercel at the new project (URL and keys), keep `API_KEY_ENCRYPTION_SECRET`, and redo the dashboard settings
   ("Auth emails", "Deploy checklist").

To try a restore without touching anything hosted, start the local stack ("End-to-end tests") and add `--local`.
Without an installed Supabase CLI, set `RESTORE_SUPABASE_CLI="npx --yes supabase@2.119.0"`. To only look inside, add
`--extract <folder>` and delete that folder afterwards: it is readable personal data.

Checked on 2026-12-20 from a local stack into a freshly recreated one: sign-in with the old password, the second
factor, row level security, identical files, and the refusal to restore twice. Not checked: a restore into a hosted
project.

## Speed measurement (Vercel Speed Insights)

`<SiteSpeedInsights />` in the root layout
([`src/shared/providers/site-speed-insights.tsx`](../src/shared/providers/site-speed-insights.tsx)) measures the
load times (Web Vitals) of real visitors, on the public pages as well as in the app. It needs no env value and no
dashboard switch: the package `@vercel/speed-insights` attaches the script, and Vercel serves
`/_vercel/speed-insights/*` itself. To view: Vercel → project → **Speed Insights**.

- **Only in the production build on Vercel** (`measuresSpeed`: `NODE_ENV=production` and `VERCEL` set, which Vercel
  sets at build and run time). In `npm run dev` and `npm run test:e2e` the package loads a debug script from
  `va.vercel-scripts.com`, which the CSP rightly blocks. Outside Vercel (`npm start`, the Docker image, the browser
  test against the production build) there is no `/_vercel/…`, and the script would be a 404 on every page. Preview
  deployments on Vercel are production builds, so measurement is in there. Whether promptprinter.app measures: the
  HTML of the start page contains the reference to `SpeedInsightsClient`.
- **Addresses are shortened before sending**
  ([`speed-insights-event.ts`](../src/shared/lib/speed-insights-event.ts)): the script sends `location.href`. Query
  and fragment are removed (sign-in links carry one-time values), every UUID in the path becomes `[id]`
  (`/chats/<uuid>` → `/chats/[id]`), and the link code of a shared prompt becomes `[token]` (`/shared/<token>` →
  `/shared/[token]`; whoever knows it reads the prompt).
- **No CSP change**: script and measurements go through `'self'`. If someone points `scriptSrc` or `endpoint` to a
  foreign host, `csp.ts` has to follow; a test in `csp.test.ts` is a reminder.
- **Costs**: free on all plans, 10,000 events in 30 days. When the limit is reached, Vercel pauses measurement for
  at least 14 days; there is no bill. The free plan shows only the Real Experience Score and counts per page. All
  Core Web Vitals (LCP, INP, CLS, FCP, TTFB) only come with Speed Insights Plus (Pro only, $10 per project and
  month plus events). As of Vercel's documentation of 2026-10-06. With `sampleRate` on `<SpeedInsights />` fewer
  events can be sent.
- **Privacy**: named in the privacy policy (sections 2, 3, 4, 6) and on `/cookies` (section 3). If what is sent
  changes, update both texts.
- **Not the same as Web Analytics** (`@vercel/analytics`, visitor numbers and referrers). That is not built in and
  not named in the legal texts, see `CLAUDE.md`, "Arbeitsregeln", the point about Dependabot PRs (Vercel bot
  branch).
