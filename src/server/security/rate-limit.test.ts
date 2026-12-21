import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clientIp, rateLimitKey, rateLimitKeyPerAddress } from "@/server/security/rate-limit";
import { counterRedisDouble } from "@tests/support/redis-double";

// The header tests check whom the key means; the scope does not matter for that.
const keyFor = (r: Request, userId?: string | null) => rateLimitKey(r, "chat", userId);

function req(headers: Record<string, string> = {}) {
  return new Request("https://promptprinter.app/api/chat", { headers });
}

describe("clientIp ausserhalb von Vercel", () => {
  beforeEach(() => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("TRUSTED_PROXY_HOPS", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("glaubt ohne TRUSTED_PROXY_HOPS keinem Kopf: der Client wählt ihn selbst", () => {
    expect(
      clientIp(req({ "x-forwarded-for": "1.2.3.4", "x-vercel-forwarded-for": "5.5.5.5", "x-real-ip": "6.6.6.6" }))
    ).toBe("unknown");
  });

  it.each(["0", "-1", "1.5", "viele"])("behandelt TRUSTED_PROXY_HOPS=%s wie nicht gesetzt", (value) => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", value);
    expect(clientIp(req({ "x-forwarded-for": "1.2.3.4" }))).toBe("unknown");
  });

  it("nimmt bei einem Proxy den letzten Eintrag, was der Client davorsetzt, zählt nicht", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
    expect(clientIp(req({ "x-forwarded-for": "9.9.9.9, 8.8.8.8" }))).toBe("8.8.8.8");
  });

  it("nimmt bei zwei Proxys den vorletzten Eintrag", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "2");
    expect(clientIp(req({ "x-forwarded-for": "9.9.9.9, 8.8.8.8, 10.0.0.1" }))).toBe("8.8.8.8");
  });

  it("zählt eine zu kurze Kette nicht", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "2");
    expect(clientIp(req({ "x-forwarded-for": "8.8.8.8" }))).toBe("unknown");
  });

  it("wertet auch mit TRUSTED_PROXY_HOPS nur x-forwarded-for aus", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
    expect(clientIp(req({ "x-vercel-forwarded-for": "5.5.5.5", "x-real-ip": "6.6.6.6" }))).toBe("unknown");
  });
});

describe("rateLimitKeyPerAddress", () => {
  beforeEach(() => vi.stubEnv("VERCEL", "1"));
  afterEach(() => vi.unstubAllEnvs());
  const from = (ip: string) =>
    rateLimitKeyPerAddress(new Request("https://promptprinter.app/", { headers: { "x-vercel-forwarded-for": ip } }), "mfa-code", "u1");

  it("zählt je Konto und IPv4-Adresse", () => {
    expect(from("203.0.113.7")).toBe("mfa-code:u:u1:ip:203.0.113.7");
    expect(from("203.0.113.8")).not.toBe(from("203.0.113.7"));
  });

  it("zählt IPv6 je /64, damit ein Anschluss nicht beliebig viele Zähler bekommt", () => {
    expect(from("2001:db8:1:1::1")).toBe("mfa-code:u:u1:ip:2001:db8:1:1::/64");
    expect(from("2001:db8:1:1:ffff:ffff:ffff:ffff")).toBe(from("2001:db8:1:1::1"));
    expect(from("2001:db8:1:2::1")).not.toBe(from("2001:db8:1:1::1"));
  });

  it("zählt eine IPv4-Adresse in IPv6-Schreibweise wie die IPv4-Adresse", () => {
    expect(from("::ffff:203.0.113.7")).toBe(from("203.0.113.7"));
  });
});

describe("rateLimitKey", () => {
  beforeEach(() => {
    vi.stubEnv("VERCEL", "1");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("keys by user id when present, ignoring headers", () => {
    expect(keyFor(req({ "x-forwarded-for": "1.2.3.4" }), "user-123")).toBe(
      "chat:u:user-123"
    );
  });

  it("falls back to the ip when userId is null", () => {
    expect(keyFor(req({ "x-forwarded-for": "1.2.3.4" }), null)).toBe("chat:ip:1.2.3.4");
  });

  // The security-relevant one. x-forwarded-for is a chain and every proxy
  // APPENDS what it saw, so the caller's own value lands FIRST and the edge's
  // observation lands LAST. Reading [0] — which this code did, and which an
  // earlier version of this very test asserted as the correct behavior — let
  // any caller mint unlimited fresh rate-limit buckets by varying a header,
  // so the limit was effectively absent for unauthenticated requests.
  it("ignores a caller-prepended x-forwarded-for entry and uses the last one", () => {
    expect(keyFor(req({ "x-forwarded-for": "  9.9.9.9 , 8.8.8.8 " }))).toBe(
      "chat:ip:8.8.8.8"
    );
  });

  it("ignores a forged chain however many entries the caller prepends", () => {
    expect(
      keyFor(req({ "x-forwarded-for": "10.0.0.1, 10.0.0.2, 10.0.0.3, 8.8.8.8" }))
    ).toBe("chat:ip:8.8.8.8");
  });

  // Hosting is Vercel: x-vercel-forwarded-for is its own name for the same
  // value as x-forwarded-for, guaranteed to survive even if a customer-added
  // proxy in front of Vercel overwrites the generic header, so it wins.
  it("prefers x-vercel-forwarded-for over the x-forwarded-for chain", () => {
    expect(
      keyFor(
        req({
          "x-vercel-forwarded-for": "5.5.5.5",
          "x-forwarded-for": "9.9.9.9, 1.1.1.1",
        })
      )
    ).toBe("chat:ip:5.5.5.5");
  });

  // cf-connecting-ip is never set by Vercel's own edge — trusting it would
  // let any caller supply their own and mint a fresh bucket at will, exactly
  // the bug this function exists to close. It must NOT be read as a client IP.
  it("ignores cf-connecting-ip entirely and falls through to the x-forwarded-for chain", () => {
    expect(
      keyFor(
        req({ "cf-connecting-ip": "5.5.5.5", "x-forwarded-for": "9.9.9.9, 1.1.1.1" })
      )
    ).toBe("chat:ip:1.1.1.1");
  });

  it("falls back to x-real-ip only when neither forwarded-for header is present", () => {
    expect(keyFor(req({ "x-real-ip": "6.6.6.6" }))).toBe("chat:ip:6.6.6.6");
  });

  it('falls back to "unknown" without any ip headers', () => {
    expect(keyFor(req())).toBe("chat:ip:unknown");
  });

  it('falls back to "unknown" rather than an empty bucket on a blank header', () => {
    expect(keyFor(req({ "x-forwarded-for": "   " }))).toBe("chat:ip:unknown");
  });
});

// #391: without an account the key counts per connection. With a single IPv6 address a /64 would start afresh with every new
// address, and the limits of the anonymous routes (auth, cli-device, …) would not apply to it.
describe("rateLimitKey ohne Konto, je Anschluss", () => {
  afterEach(() => vi.unstubAllEnvs());
  const anonymous = (ip: string) => rateLimitKey(req({ "x-vercel-forwarded-for": ip }), "auth");

  it("zählt IPv6 je /64: jede Adresse im selben Netz teilt den Zähler, ein anderes Netz hat seinen eigenen", () => {
    vi.stubEnv("VERCEL", "1");
    expect(anonymous("2001:db8:1:1::1")).toBe("auth:ip:2001:db8:1:1::/64");
    expect(anonymous("2001:db8:1:1:ffff:ffff:ffff:ffff")).toBe(anonymous("2001:db8:1:1::1"));
    expect(anonymous("2001:DB8:1:1:0:0:0:2")).toBe(anonymous("2001:db8:1:1::1"));
    expect(anonymous("2001:db8:1:2::1")).not.toBe(anonymous("2001:db8:1:1::1"));
  });

  it("lässt IPv4 und \"unknown\", wie sie sind, und zählt ::ffff:a.b.c.d wie die IPv4-Adresse", () => {
    vi.stubEnv("VERCEL", "1");
    expect(anonymous("203.0.113.7")).toBe("auth:ip:203.0.113.7");
    expect(anonymous("203.0.113.8")).not.toBe(anonymous("203.0.113.7"));
    expect(anonymous("::ffff:203.0.113.7")).toBe(anonymous("203.0.113.7"));
    expect(rateLimitKey(req(), "auth")).toBe("auth:ip:unknown");
  });

  it("gilt auch für eine eigene Installation hinter einem Proxy (TRUSTED_PROXY_HOPS)", () => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
    const behindProxy = (ip: string) => rateLimitKey(req({ "x-forwarded-for": `198.51.100.1, ${ip}` }), "auth");
    expect(behindProxy("2001:db8:1:1::a")).toBe("auth:ip:2001:db8:1:1::/64");
    expect(behindProxy("2001:db8:1:1::b")).toBe(behindProxy("2001:db8:1:1::a"));
  });

  it("gibt Turnstile weiter die genaue Adresse: clientIp fasst nichts zusammen", () => {
    vi.stubEnv("VERCEL", "1");
    expect(clientIp(req({ "x-vercel-forwarded-for": "2001:db8:1:1::1" }))).toBe("2001:db8:1:1::1");
  });
});

// #147: Upstash counts per key and window; the ceiling is no part of the key. If chat and data export shared a key, five chat
// answers would lock the export (limit 5).
describe("rateLimitKey, ein Zähler je Aktion", () => {
  it("trennt dieselbe Person nach Aktion", () => {
    const r = req({ "x-forwarded-for": "1.2.3.4" });
    expect(rateLimitKey(r, "chat", "user-1")).not.toBe(rateLimitKey(r, "account-export", "user-1"));
    expect(rateLimitKey(r, "chat", null)).not.toBe(rateLimitKey(r, "auth", null));
  });

  it("trennt zwei Personen innerhalb derselben Aktion", () => {
    const r = req();
    expect(rateLimitKey(r, "chat", "user-1")).not.toBe(rateLimitKey(r, "chat", "user-2"));
  });
});

describe("rateLimit, eine Aktion verbraucht die andere nicht (#147)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("lässt den Datenexport zu, wenn der Chat seine Stunde schon verbraucht hat", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    vi.resetModules();
    const { rateLimit, rateLimitKey: key } = await import("@/server/security/rate-limit");
    const r = new Request("https://promptprinter.app/api/chat");
    const hour = 60 * 60 * 1000;

    for (let i = 0; i < 5; i++) {
      expect((await rateLimit(key(r, "chat", "user-147"), { limit: 120, windowMs: hour })).allowed).toBe(true);
    }

    const exported = await rateLimit(key(r, "account-export", "user-147"), { limit: 5, windowMs: hour });
    expect(exported.allowed).toBe(true);
    expect(exported.remaining).toBe(4);
  });
});

// redis/isProduction are module-level singletons resolved from process.env at
// import time, so exercising both configurations needs a fresh module
// instance per test (vi.resetModules() + a dynamic re-import) rather than
// the statically-imported rateLimitKey above.
describe("rateLimit, Upstash-missing behavior differs by environment", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("fails closed in production when Upstash isn't configured, instead of a per-instance fallback", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    vi.resetModules();
    const { rateLimit } = await import("@/server/security/rate-limit");

    const result = await rateLimit("ip:1.2.3.4", { limit: 5, windowMs: 60_000 });
    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
  });

  it("still uses the in-memory limiter outside production when Upstash isn't configured", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    vi.resetModules();
    const { rateLimit } = await import("@/server/security/rate-limit");

    const result = await rateLimit("ip:dev-check", { limit: 5, windowMs: 60_000 });
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(4);
  });

  it("zählt im Einzelbetrieb (SELF_HOSTED=1) in Produktion im Speicher, mit der vollen Grenze", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SELF_HOSTED", "1");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    vi.resetModules();
    const { rateLimit } = await import("@/server/security/rate-limit");

    const ceiling = { limit: 2, windowMs: 60_000 };
    expect(await rateLimit("ip:self-hosted", ceiling)).toMatchObject({ allowed: true, remaining: 1 });
    expect(await rateLimit("ip:self-hosted", ceiling)).toMatchObject({ allowed: true, remaining: 0 });
    // The limit still holds: the third call in the window is rejected.
    expect(await rateLimit("ip:self-hosted", ceiling)).toMatchObject({ allowed: false });
  });

  it.each([
    ["SELF_HOSTED=1 auf Vercel", { SELF_HOSTED: "1", VERCEL: "1" }],
    ["SELF_HOSTED=true", { SELF_HOSTED: "true", VERCEL: "" }],
    ["SELF_HOSTED=0", { SELF_HOSTED: "0", VERCEL: "" }],
  ])("bleibt in Produktion geschlossen: %s", async (_label, env) => {
    vi.stubEnv("NODE_ENV", "production");
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    vi.resetModules();
    const { rateLimit } = await import("@/server/security/rate-limit");

    expect(await rateLimit("ip:strict", { limit: 5, windowMs: 60_000 })).toMatchObject({ allowed: false, remaining: 0 });
  });
});

// QA finding P-5: the fallback map only ever overwrote expired entries, never
// deleted them, so any caller cycling through distinct keys grew it forever —
// most obviously an attacker varying x-forwarded-for before that was fixed,
// but any legitimate churn of unique keys had the same effect.
describe("in-memory fallback bucket sweep (QA finding P-5)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("sweeps expired entries out after enough writes, instead of growing forever", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    vi.resetModules();
    const { rateLimit, SWEEP_EVERY_N_WRITES, __unsafeFallbackBucketCountForTests } = await import(
      "@/server/security/rate-limit"
    );

    // Already-expired on arrival (negative window), so every one of these is
    // sweep-eligible. The Nth write is itself what triggers the sweep, and by
    // then every entry so far — including the one this exact call just
    // inserted, also already "expired" under a negative window — qualifies,
    // so the map is back to empty right at the threshold, not still holding
    // all N of them.
    for (let i = 0; i < SWEEP_EVERY_N_WRITES; i++) {
      await rateLimit(`ip:sweep-test-${i}`, { limit: 5, windowMs: -1 });
    }
    expect(__unsafeFallbackBucketCountForTests()).toBe(0);

    // A fresh, non-expired write afterwards is unaffected: the sweep counter
    // only just reset, so this one just lands in the (now-empty) map.
    await rateLimit("ip:sweep-trigger", { limit: 5, windowMs: 60_000 });
    expect(__unsafeFallbackBucketCountForTests()).toBe(1);
  });

  it("never sweeps a still-live entry", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    vi.resetModules();
    const { rateLimit, SWEEP_EVERY_N_WRITES, __unsafeFallbackBucketCountForTests } = await import(
      "@/server/security/rate-limit"
    );

    // The live write is #1 of the sweep-trigger count, so exactly
    // SWEEP_EVERY_N_WRITES - 1 more (all pre-expired) land the Nth write —
    // the one that actually triggers the sweep — on the last of THIS loop,
    // clearing every one of them (all already expired by then) while the
    // live entry, written first and never expired, is untouched.
    await rateLimit("ip:still-live", { limit: 5, windowMs: 60_000 });
    for (let i = 0; i < SWEEP_EVERY_N_WRITES - 1; i++) {
      await rateLimit(`ip:sweep-test-${i}`, { limit: 5, windowMs: -1 });
    }
    // Directly: exactly the one live entry survived the sweep, nothing else
    // lingered and nothing got swept that shouldn't have been.
    expect(__unsafeFallbackBucketCountForTests()).toBe(1);
    // And behaviourally: the second call against it sees an existing bucket
    // (remaining drops from 4, not reset to 4 again as a fresh one would).
    const result = await rateLimit("ip:still-live", { limit: 5, windowMs: 60_000 });
    expect(result.remaining).toBe(3);
  });
});

// QA finding P-7: a Redis outage used to degrade to the FULL configured
// limit per instance. With N warm serverless instances each enforcing that
// independently, the real ceiling across the deployment is N times higher
// than `limit` says — worst exactly when an attack is likely already
// underway.
describe("rateLimit degrades to a stricter fallback on a Redis call failure (QA finding P-7)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock("@upstash/redis");
    vi.doUnmock("@upstash/ratelimit");
    vi.resetModules();
  });

  it("enforces a tenth of the configured limit, not the full limit, once Redis itself errors", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "token");
    vi.doMock("@upstash/redis", () => ({ Redis: { fromEnv: () => ({}) } }));
    vi.doMock("@upstash/ratelimit", () => ({
      Ratelimit: Object.assign(
        vi.fn().mockImplementation(() => ({
          limit: vi.fn().mockRejectedValue(new Error("upstash unreachable")),
        })),
        { fixedWindow: vi.fn() }
      ),
    }));
    vi.resetModules();
    const { rateLimit } = await import("@/server/security/rate-limit");

    // limit: 20 degrades to ceil(20/10) = 2, not the full 20.
    const first = await rateLimit("ip:outage-test", { limit: 20, windowMs: 60_000 });
    const second = await rateLimit("ip:outage-test", { limit: 20, windowMs: 60_000 });
    const third = await rateLimit("ip:outage-test", { limit: 20, windowMs: 60_000 });

    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(third.allowed).toBe(false);
  });

  it("never lets the degraded limit round down to zero", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "token");
    vi.doMock("@upstash/redis", () => ({ Redis: { fromEnv: () => ({}) } }));
    vi.doMock("@upstash/ratelimit", () => ({
      Ratelimit: Object.assign(
        vi.fn().mockImplementation(() => ({
          limit: vi.fn().mockRejectedValue(new Error("upstash unreachable")),
        })),
        { fixedWindow: vi.fn() }
      ),
    }));
    vi.resetModules();
    const { rateLimit } = await import("@/server/security/rate-limit");

    // limit: 5 would floor-divide to 0 without the Math.max(1, …) guard,
    // which would refuse every request rather than degrading gracefully.
    const result = await rateLimit("ip:tiny-limit", { limit: 5, windowMs: 60_000 });
    expect(result.allowed).toBe(true);
  });
});

// reserveFailoverCall: the own daily budget for turns on the fallback provider. The number itself (default 200,
// LLM_FAILOVER_DAILY_CALLS) is tested here, llm-failover.test.ts only uses a stand-in.
describe("reserveFailoverCall", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock("@upstash/redis");
    vi.resetModules();
  });

  async function withRedis(incr: ReturnType<typeof vi.fn>) {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "token");
    const redis = { incr, decr: vi.fn(), expire: vi.fn() };
    vi.doMock("@upstash/redis", () => ({ Redis: { fromEnv: () => counterRedisDouble(redis) } }));
    vi.resetModules();
    return await import("@/server/security/rate-limit");
  }

  it("erlaubt bis zum Standardbudget von 200 und sperrt danach", async () => {
    vi.stubEnv("LLM_FAILOVER_DAILY_CALLS", undefined);
    const atLimit = await withRedis(vi.fn().mockResolvedValue(200));
    expect((await atLimit.reserveFailoverCall())?.allowed).toBe(true);
    const over = await withRedis(vi.fn().mockResolvedValue(201));
    expect((await over.reserveFailoverCall())?.allowed).toBe(false);
  });

  it("nimmt LLM_FAILOVER_DAILY_CALLS statt des Standards", async () => {
    vi.stubEnv("LLM_FAILOVER_DAILY_CALLS", "5");
    const { reserveFailoverCall } = await withRedis(vi.fn().mockResolvedValue(6));
    expect((await reserveFailoverCall())?.allowed).toBe(false);
  });

  it("behandelt einen leeren, leerzeichenhaltigen oder unsinnigen Wert wie einen fehlenden (Standard 200), nie als 0", async () => {
    for (const bad of ["", "   ", "keine-zahl", "0", "-3"]) {
      vi.stubEnv("LLM_FAILOVER_DAILY_CALLS", bad);
      const { reserveFailoverCall } = await withRedis(vi.fn().mockResolvedValue(199));
      expect((await reserveFailoverCall())?.allowed, JSON.stringify(bad)).toBe(true);
    }
  });
});

// reserveServerKeyCall is the global circuit breaker from QA finding S-1,
// step 4: a ceiling on the operator's own provider key per UTC day, whoever
// runs it up. Same fresh-module-per-test pattern as above.
describe("reserveServerKeyCall", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock("@upstash/redis");
    vi.resetModules();
  });

  async function withRedis(incr: ReturnType<typeof vi.fn>, decr = vi.fn(), expire = vi.fn()) {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "token");
    vi.doMock("@upstash/redis", () => ({ Redis: { fromEnv: () => counterRedisDouble({ incr, decr, expire }) } }));
    vi.resetModules();
    return await import("@/server/security/rate-limit");
  }

  it("returns null without Redis, so the guard never blocks chat on its own absence", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    vi.resetModules();
    const { reserveServerKeyCall } = await import("@/server/security/rate-limit");

    expect(await reserveServerKeyCall()).toBeNull();
  });

  it("allows a call well under the default budget", async () => {
    const { reserveServerKeyCall } = await withRedis(vi.fn().mockResolvedValue(12));
    expect((await reserveServerKeyCall())?.allowed).toBe(true);
  });

  it("refuses once the default daily budget is exceeded", async () => {
    const { reserveServerKeyCall } = await withRedis(vi.fn().mockResolvedValue(1001));
    expect((await reserveServerKeyCall())?.allowed).toBe(false);
  });

  it("honours LLM_DAILY_CALL_BUDGET over the default", async () => {
    vi.stubEnv("LLM_DAILY_CALL_BUDGET", "5");
    const { reserveServerKeyCall } = await withRedis(vi.fn().mockResolvedValue(6));
    expect((await reserveServerKeyCall())?.allowed).toBe(false);
  });

  it("ignores a nonsense budget value and falls back to the default", async () => {
    vi.stubEnv("LLM_DAILY_CALL_BUDGET", "keine-zahl");
    const { reserveServerKeyCall } = await withRedis(vi.fn().mockResolvedValue(999));
    expect((await reserveServerKeyCall())?.allowed).toBe(true);
  });

  // Number("") is 0. A budget set to empty must not mean "no call allowed" (the app would answer every admin and every free turn
  // with "daily budget used up"); it must mean the default.
  it("treats an empty or blank budget like an unset one (default 1000), not as zero", async () => {
    for (const blank of ["", "   "]) {
      vi.stubEnv("LLM_DAILY_CALL_BUDGET", blank);
      const { reserveServerKeyCall } = await withRedis(vi.fn().mockResolvedValue(999));
      expect((await reserveServerKeyCall())?.allowed, JSON.stringify(blank)).toBe(true);
    }
  });

  it("refuses a zero or negative budget value too, and uses the default instead", async () => {
    for (const bad of ["0", "-5"]) {
      vi.stubEnv("LLM_DAILY_CALL_BUDGET", bad);
      const { reserveServerKeyCall } = await withRedis(vi.fn().mockResolvedValue(999));
      expect((await reserveServerKeyCall())?.allowed, bad).toBe(true);
    }
  });

  it("keys by UTC day and sets a cleanup expiry on the first call of that day", async () => {
    const incr = vi.fn().mockResolvedValue(1);
    const expire = vi.fn().mockResolvedValue(1);
    const { reserveServerKeyCall } = await withRedis(incr, vi.fn(), expire);

    await reserveServerKeyCall();

    const day = new Date().toISOString().slice(0, 10);
    expect(incr).toHaveBeenCalledWith(`llm-daily-calls:${day}`);
    expect(expire).toHaveBeenCalledWith(`llm-daily-calls:${day}`, 2 * 24 * 60 * 60, "NX");
  });

  it("release() gives the slot back, so a failed turn costs no budget", async () => {
    const decr = vi.fn().mockResolvedValue(11);
    const { reserveServerKeyCall } = await withRedis(vi.fn().mockResolvedValue(12), decr);

    await (await reserveServerKeyCall())?.release();

    const day = new Date().toISOString().slice(0, 10);
    expect(decr).toHaveBeenCalledWith(`llm-daily-calls:${day}`);
  });

  it("fails open when Redis errors, so a hiccup does not take chat down for everyone", async () => {
    const { reserveServerKeyCall } = await withRedis(
      vi.fn().mockRejectedValue(new Error("down"))
    );
    expect(await reserveServerKeyCall()).toBeNull();
  });
});
