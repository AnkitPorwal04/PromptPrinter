# Docker: starting and stopping PromptPrinter

**Requirement:** Docker Desktop must be **running** (whale icon at the bottom right calm/green). Check with:

```powershell
docker info
```

If that returns an error → open Docker Desktop and wait until it has started.

---

> ⚠️ **Since 2026-08, `docker-compose.yml` is the dev stack, no longer prod.**
> The bare command `docker compose up --build` (without `-f`) used to silently build the strict production image,
> which aborted at boot without Upstash and the encryption secret with
> `[env] ... required environment variable(s) missing` — a dev machine usually does not carry these secrets. Now it
> is the other way round: the bare command starts dev, production strictly needs `-f docker-compose.prod.yml`, so it
> cannot happen out of habit.

## Development, the replacement for `npm run dev` (with hot reload + Turbopack)

```powershell
npm run docker:dev
```

First checks whether `.env.local` carries the mandatory variables for dev (`scripts/check-env.mjs`, see the command
before it: only Supabase + app URL, see below why), and only then starts the container. Without the check the error
used to show up only after the start. Directly without a check: `docker compose up --build`
(`docker-compose.yml` without `-f` is the dev stack).

- The app runs on **http://localhost:3000**
- Code changes reload **automatically** (hot reload through Turbopack, the source code is mounted into the
  container)
- Reads your **`.env.local`**
- `--build` really builds something now: the Dockerfile has its own `dev` build target (installs dependencies in a
  cached layer, exactly like the production build). The first start takes a while, every following one is fast as
  long as `package-lock.json` does not change.
- Needs **no** `UPSTASH_REDIS_REST_URL`/`_TOKEN`: outside production, `src/server/security/rate-limit.ts` falls
  back to an in-memory limiter.
- `API_KEY_ENCRYPTION_SECRET` is optional here too, but without it nothing can be saved under "Your own API keys":
  there is no fixed substitute key. The command in `.env.example` creates a throwaway value.

**Stopping:** in the same terminal **`Ctrl + C`**, then clean up properly:

```powershell
docker compose down
```

Start in the background: `... up -d --build` · View logs: `docker compose logs -f`

---

## Production, the built image (as it would be deployed)

```powershell
npm run docker:prod
```

- The app runs on **http://localhost:3001**
- Builds the optimised **standalone image** (Dockerfile target `runner`) and starts `node server.js` as a non-root
  user
- `--env-file .env.local` makes sure that the `NEXT_PUBLIC_*` values are baked in at build time (they end up in the
  client bundle)
- Checks **both** files first (`.env` for the container runtime through `env_file`, `.env.local` for the
  `NEXT_PUBLIC_*` build args). This is the trap from CLAUDE.md: two different files for two different mechanisms,
  and forgetting one of them used to show up only after the start.
- Stays **strictly fail-closed**: if a mandatory variable is missing (Supabase, `API_KEY_ENCRYPTION_SECRET`, both
  `UPSTASH_*`), the start aborts instead of coming up in a functionally dead state. The same applies to a
  `NEXT_PUBLIC_APP_URL` without https (see below).
- Self-hosted with your own model and without Upstash: `SELF_HOSTED=1` in `.env`, steps in
  [SETUP.md](SETUP.md), "Self-hosting". Note that `npm run docker:prod` still needs **both** files
  in that setup too: the env check always requires `.env.local`, and the command passes it with
  `--env-file`. If you only want to maintain `.env`, start the stack directly with Compose instead:
  `docker compose -f docker-compose.prod.yml up --build -d` (no `--env-file`, no env check; then
  `.env` alone is enough, for the build args too).

Directly without a check: `docker compose -f docker-compose.prod.yml --env-file .env.local up --build -d`

**Stopping:**

```powershell
docker compose -f docker-compose.prod.yml down
```

To rebuild after code changes: the same `up --build` command again.

---

## Running behind a reverse proxy

Port 3001 speaks plain http and does not belong directly on the internet: a reverse proxy that terminates TLS goes
in front. `docker-compose.prod.yml` therefore binds it only to `127.0.0.1`; if the proxy runs on another machine or
in another network, set `HOST_BIND` in `.env.local` to that interface, never to `0.0.0.0` without a firewall in
front. Three things depend on it:

- **`NEXT_PUBLIC_APP_URL` is the public https address.** Otherwise the session cookies get no `Secure`, and the
  links in emails point to the wrong address. That is why the image does not start in production with an http
  address. Only for a local try on `http://localhost:3001`: `ALLOW_INSECURE_APP_URL=1` in `.env`.

- **`TRUSTED_PROXY_HOPS` in `.env`:** the number of proxies in front of the container. The app evaluates
  `X-Forwarded-For` only according to it and takes the n-th entry from the end. Without the value it believes no
  header, because the client could send it itself: all anonymous requests then share one rate limit counter
  (`auth`, `contact`, `cli-device`, `cli-token`, `cli-refresh`, `cli-logout`), and a warning appears at startup.
  That is safe, but gets tight with more than a handful of visitors.
- **The proxy must append or overwrite,** never pass the client's header on unchanged as the only value. With
  nginx: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`. The container must only be reachable
  through the proxy, otherwise a client sets the header past it.

None of this is needed on Vercel: the edge sets the headers itself there.

---

## Is this still tested?

Yes, since 2026-10-04 ([`.github/workflows/docker.yml`](../.github/workflows/docker.yml)). Production runs on
Vercel, not in this container; this path is the way for your own installation, and that is exactly why it rots
silently if nothing builds it.

The run builds the production image with `docker-compose.prod.yml` as described above, starts it with placeholder
values (no real credentials, no connections to Supabase or Upstash are made) and waits until the container's
health check is green and `/api/health` says `"status":"ok"`. Along the way it checks that there is no env file in
the image, that the container does not run as root and that `docker-compose.yml` (the dev stack) is valid.

It runs on changes to `Dockerfile`, `.dockerignore`, the compose files, `package.json`, `package-lock.json` and
`next.config.ts`, and **every Monday on `main`**, because even an unchanged repository rots, for example when a
pinned version can no longer be obtained. The base image (`node:24-alpine`) is pinned by digest and changes only by
hand (`docs/SETUP.md`, "Node version"). By hand: in the Actions tab, "Docker" → "Run workflow".

Red means: the documented commands above no longer work like that. The container's logs are in the run under
"Container-Logs bei Fehler".

---

## Cheat sheet

| What | Command |
|---|---|
| Start dev (with env check) | `npm run docker:dev` |
| Stop dev | `Ctrl + C`, then `docker compose down` |
| Start prod (with env check, needs `.env` and `.env.local`) | `npm run docker:prod` |
| Start prod self-hosted (only `.env`) | `docker compose -f docker-compose.prod.yml up --build -d` |
| Stop prod | `docker compose -f docker-compose.prod.yml down` |
| Check env files only | `node scripts/check-env.mjs dev` or `... prod` |
| Running containers | `docker ps` |
| Logs (dev) | `docker compose logs -f` |
| Delete containers + volumes (dev) | `docker compose down -v` |

---

## A note on `npm run dev`

`npm run dev` stays, because the **dev container calls it internally** (`next dev --turbopack`), so it must not be
removed. But your workflow is now **one Docker command** instead of npm directly:

```powershell
docker compose up --build
```

While the container runs you no longer need `npm run dev` on the host.

> **If an old `npm run dev` is still hanging on port 3000** and Docker cannot bind the port:
> `npx kill-port 3000` (or `Ctrl + C` in the old terminal).
