import "server-only";

/**
 * Rate limiter. Uses Upstash Redis when UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN are set: durable and shared across
 * serverless instances, the only limiter that is actually global. Falls back to an in-memory map when unconfigured, but that
 * fallback is scoped to one process/instance: fine for local dev (a single process), not a real limit in serverless/multi-instance
 * production (each instance gets its own N requests, multiplying the real ceiling by however many instances are warm). In
 * production without Upstash configured, requests fail closed instead of silently running under a limiter that no longer limits
 * anything global, except in single-instance operation (server/self-hosted.ts): one process, for which the in-memory map is the
 * whole limit.
 */
import { Ratelimit } from "@upstash/ratelimit";
import { logWarning } from "@/shared/lib/observability";
import { logRateLimited } from "@/server/security/security-log";
import { redis } from "@/server/security/redis-client";
import { addressBucket } from "@/server/security/url-safety";
import { isSelfHosted } from "@/server/self-hosted";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

// ─── In-memory fallback ──────────────────────────────────────────────────────
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

// Every key that ever hits the fallback gets an entry that only ever
// OVERWRITES on expiry, never deletes: a single caller
// cycling through many keys (any IP, and before rateLimitKey's own fix, any
// value a caller could put in x-forwarded-for) grew this map forever. A
// counter that sweeps expired entries out every Nth write bounds it without
// a size-limited cache dependency for what is already only a fallback path
// (Upstash is the real limiter; this only runs when it's unset, or once per
// key in dev). 1000 is arbitrary, just infrequent enough that the sweep
// itself is never the hot path.
let writesSinceSweep = 0;
// Exported so the test can drive exactly this many writes rather than
// hardcoding a copy of the threshold that could silently drift from it.
export const SWEEP_EVERY_N_WRITES = 1000;

function sweepExpiredBuckets(now: number) {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt < now) buckets.delete(key);
  }
}

/**
 * Test-only introspection into the fallback map's size, so the sweep can be
 * verified without 1000 real calls per test. Not used by any runtime code
 * path — the map itself stays module-private everywhere else.
 */
export function __unsafeFallbackBucketCountForTests(): number {
  return buckets.size;
}

function memoryRateLimit(
  key: string,
  { limit, windowMs }: { limit: number; windowMs: number }
): RateLimitResult {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt < now) {
    const resetAt = now + windowMs;
    buckets.set(key, { count: 1, resetAt });
    if (++writesSinceSweep >= SWEEP_EVERY_N_WRITES) {
      writesSinceSweep = 0;
      sweepExpiredBuckets(now);
    }
    return { allowed: true, remaining: limit - 1, resetAt };
  }

  if (bucket.count >= limit) {
    return { allowed: false, remaining: 0, resetAt: bucket.resetAt };
  }

  bucket.count += 1;
  return { allowed: true, remaining: limit - bucket.count, resetAt: bucket.resetAt };
}

// ─── Upstash (production) ────────────────────────────────────────────────────

const isProduction = process.env.NODE_ENV === "production";
let warnedMissingRedisInProduction = false;

// One Ratelimit per (limit, windowMs) combo. Several routes call rateLimit()
// with their own limit/window (chat, projects, settings/api-key, account),
// each with a different ceiling, so this memoises per combo rather than
// hardcoding a fixed set, avoiding rebuilding a limiter on every request.
// The ceiling is NOT part of the Redis key, so routes only get separate
// counters through separate keys (see RateLimitScope).
const limiters = new Map<string, Ratelimit>();

function getLimiter(limit: number, windowMs: number): Ratelimit {
  const cacheKey = `${limit}:${windowMs}`;
  let limiter = limiters.get(cacheKey);
  if (!limiter) {
    limiter = new Ratelimit({
      redis: redis!,
      limiter: Ratelimit.fixedWindow(limit, `${windowMs} ms`),
      prefix: "promptprinter/rl",
      analytics: false,
    });
    limiters.set(cacheKey, limiter);
  }
  return limiter;
}

export async function rateLimit(key: string, ceiling: { limit: number; windowMs: number }): Promise<RateLimitResult> {
  const result = await checkRateLimit(key, ceiling);
  if (!result.allowed) logRateLimited(key);
  return result;
}

async function checkRateLimit(
  key: string,
  { limit, windowMs }: { limit: number; windowMs: number }
): Promise<RateLimitResult> {
  if (redis) {
    try {
      const { success, remaining, reset } = await getLimiter(limit, windowMs).limit(key);
      return { allowed: success, remaining, resetAt: reset };
    } catch (err) {
      // Redis unreachable, degrade to the in-memory limiter instead of failing
      // the request outright. Limiting stays on, but only per-instance now: N
      // warm serverless instances each enforce this independently, so the real
      // ceiling across the deployment is N times higher than `limit` says.
      // Feeding the same `limit` through here would silently multiply the
      // configured ceiling for as long as the outage lasts — precisely the
      // moment an actual attack is most likely underway,
      // rather than degrading. A tenth of the real limit per instance is a
      // deliberately blunt compromise: still lets legitimate traffic through
      // during a brief hiccup, without handing out N times the real ceiling.
      logWarning("rate_limit.redis_call_failed", {
        error: err instanceof Error ? err.message : String(err),
        degradedLimit: Math.max(1, Math.ceil(limit / 10)),
        originalLimit: limit,
      });
      return memoryRateLimit(key, { limit: Math.max(1, Math.ceil(limit / 10)), windowMs });
    }
  }

  if (isProduction && !isSelfHosted()) {
    // Upstash was never configured at all, not a transient outage, a missing
    // setup step. Refuse instead of quietly enforcing a per-instance limit
    // that isn't a real ceiling anymore (see the module comment above).
    if (!warnedMissingRedisInProduction) {
      warnedMissingRedisInProduction = true;
      logWarning("rate_limit.redis_missing_in_production", {
        note:
          "UPSTASH_REDIS_REST_URL/_TOKEN fehlen, Requests werden abgelehnt statt auf einen " +
          "Per-Instanz-Limiter zurueckzufallen, der nichts mehr begrenzt.",
      });
    }
    return { allowed: false, remaining: 0, resetAt: Date.now() + windowMs };
  }

  return memoryRateLimit(key, { limit, windowMs });
}

// The server's daily budget lives in daily-budget.ts and stays reachable from here.
export {
  readDailyServerKeyUsage,
  reserveFailoverCall,
  reserveServerKeyCall,
} from "@/server/security/daily-budget";

/**
 * One counter per action. Upstash builds the Redis key from prefix, identifier and time window; the ceiling is no part of it: two
 * routes with the same key and the same window raise the same counter and compare it only with their own limit. Five chat answers
 * would thus lock the data export (limit 5). So every route has its own name, and `rateLimitKey` requires it. Every entry may
 * occur exactly once (tests/guards/rate-limit-scopes.test.ts).
 */
export type RateLimitScope =
  | "chat"
  | "projects"
  | "brain"
  | "brain-status"
  | "consent"
  | "contact"
  | "auth"
  | "api-key-save"
  | "api-key-update"
  | "api-key-delete"
  | "account-delete"
  | "account-export"
  | "cli-device"
  | "cli-approve"
  | "cli-token"
  | "cli-refresh"
  | "cli-logout"
  | "cli-sessions"
  | "cli-session-revoke"
  | "mfa-status"
  | "mfa-enroll"
  | "mfa-code"
  | "mfa-recover"
  | "cli-me"
  | "cli-prompts"
  | "cli-prompt"
  | "prompt-share"
  | "prompt-share-read"
  | "prompt-share-revoke"
  | "share-view"
  | "test-run";

/**
 * The counter a request counts against, always within a `scope`: the signed-in account, otherwise the connection
 * (clientAddressBucket). The branch without an account is the only brake on the anonymous routes: auth, contact, cli-device,
 * cli-token, cli-refresh and cli-logout are called without a user. Which header supplies the address and why only that one is
 * explained at clientIp.
 */
export function rateLimitKey(
  req: Request,
  scope: RateLimitScope,
  userId?: string | null
): string {
  if (userId) return `${scope}:u:${userId}`;
  return `${scope}:ip:${clientAddressBucket(req)}`;
}

/**
 * The counter of one account from one connection (clientAddressBucket). For limits that someone with the same account (say, with
 * the password) should not be able to use up for the owner. The log (logRateLimited) reads only scope and account from it, never
 * the address.
 */
export function rateLimitKeyPerAddress(req: Request, scope: RateLimitScope, userId: string): string {
  return `${scope}:u:${userId}:ip:${clientAddressBucket(req)}`;
}

/**
 * A request's connection as the identifier of a counter: the address from clientIp, IPv6 as its /64 (addressBucket). A connection
 * usually gets a whole /64; with the single address every address in it would get a fresh counter. Every per-IP counter takes this
 * identifier: rateLimitKey without an account, rateLimitKeyPerAddress and the free allowance's daily limit (server/free-trial.ts).
 * Turnstile still gets the exact address from clientIp.
 */
export function clientAddressBucket(req: Request): string {
  return addressBucket(clientIp(req));
}

/**
 * The caller's exact address as the edge reports it, e.g. for `remoteip` at Turnstile; a counter uses clientAddressBucket. This is
 * the only derivation of the address: a second one elsewhere would easily accept a header again that the caller picks, and every
 * new value in it would be a fresh counter.
 *
 * On Vercel only the headers the edge itself sets count, per its documentation
 * (https://vercel.com/docs/headers/request-headers): x-vercel-forwarded-for first, because a proxy a customer puts in front of
 * Vercel cannot overwrite it, then x-forwarded-for and x-real-ip with the same value. Vercel never sets cf-connecting-ip, so
 * anyone could send it. x-forwarded-for is a chain: every proxy appends what it saw, so the caller's value stands first and the
 * one the edge observed last. Vercel overwrites the header with a single value; the last entry counts anyway, in case a trusted
 * proxy in front of Vercel makes it a chain again.
 *
 * Forwarding headers tell the truth only if an edge sets them. On Vercel (VERCEL is always set there) that is the case. A
 * self-run installation says in TRUSTED_PROXY_HOPS how many proxies stand in front of it; without it the client sends the header
 * itself and every value would be a fresh counter, so "unknown" applies: all anonymous requests share one counter
 * (docs/DOCKER.md).
 */
export function clientIp(req: Request): string {
  if (!process.env.VERCEL) return selfHostedClientIp(req);

  // x-vercel-forwarded-for first: identical to x-forwarded-for, but immune to
  // being overwritten by a proxy the customer places in front of Vercel.
  for (const header of ["x-vercel-forwarded-for", "x-forwarded-for"]) {
    const chain = req.headers.get(header);
    if (chain) {
      // Last entry only: everything before it was supplied by the caller.
      // Vercel itself sends a single value (it overwrites, not appends), so
      // this is a no-op there — it only matters for a Trusted Proxy chain.
      const last = chain.split(",").at(-1)?.trim();
      if (last) return last;
    }
  }

  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;

  return "unknown";
}

/**
 * Every proxy appends what it saw. With n trusted proxies the client is therefore at the n-th position from the end, everything
 * before it was sent by the client itself. A shorter chain did not pass through these proxies and does not count.
 */
function selfHostedClientIp(req: Request): string {
  const hops = Number(process.env.TRUSTED_PROXY_HOPS);
  if (!Number.isInteger(hops) || hops < 1) return "unknown";
  const chain = req.headers.get("x-forwarded-for")?.split(",") ?? [];
  return chain.at(-hops)?.trim() || "unknown";
}
