import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

// Security-Audit finding M-4: the container healthcheck used to GET "/", the
// marketing page, which renders from static output regardless of whether the
// backend is reachable — so a broken deployment reported healthy.

const originalEnv = { ...process.env };

const probe = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/server/health-probe", () => ({ dependenciesReachable: probe }));

const get = (query = "") => GET(new Request(`http://localhost/api/health${query}`));

const REQUIRED = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
];

function setAllRequired() {
  for (const name of REQUIRED) process.env[name] = "set";
}

afterEach(() => {
  process.env = { ...originalEnv };
  probe.mockReset();
  probe.mockResolvedValue(true);
});

describe("GET /api/health", () => {
  it("reports ok when every load-bearing variable is present", async () => {
    setAllRequired();
    const res = await get();
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ status: "ok" });
  });

  it.each(REQUIRED)("fails the probe with 503 when %s is missing", async (missing) => {
    setAllRequired();
    delete process.env[missing];

    const res = await get();

    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ status: "degraded" });
  });

  it("treats a blank value as missing", async () => {
    setAllRequired();
    process.env.SUPABASE_SERVICE_ROLE_KEY = "   ";
    expect((await get()).status).toBe(503);
  });

  // The endpoint is unauthenticated by necessity, so it must not become a
  // reconnaissance tool: no versions, no hostnames, no provider names, and no
  // hint about WHICH variable is missing.
  it("never reveals which configuration is missing", async () => {
    setAllRequired();
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    const body = (await (await get()).json()) as Record<string, unknown>;

    expect(Object.keys(body)).toEqual(["status"]);
    expect(JSON.stringify(body)).not.toContain("SUPABASE");
  });

  it("is never cached, so a probe always sees current state", async () => {
    setAllRequired();
    expect((await get()).headers.get("cache-control")).toBe("no-store");
  });
});

describe("GET /api/health im Einzelbetrieb (SELF_HOSTED=1)", () => {
  function selfHostedWithoutUpstash() {
    setAllRequired();
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.VERCEL;
    process.env.SELF_HOSTED = "1";
  }

  it("ist ohne Upstash gesund: das Ratenlimit zählt dort im Speicher", async () => {
    selfHostedWithoutUpstash();
    expect((await get()).status).toBe(200);
  });

  it("verlangt Supabase weiter", async () => {
    selfHostedWithoutUpstash();
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect((await get()).status).toBe(503);
  });

  it("gilt auf Vercel nicht: dort bleibt Upstash Pflicht", async () => {
    selfHostedWithoutUpstash();
    process.env.VERCEL = "1";
    expect((await get()).status).toBe(503);
  });
});

describe("GET /api/health?deep=1", () => {
  it("fragt Datenbank und Redis nur mit ?deep=1", async () => {
    setAllRequired();
    probe.mockResolvedValue(false);

    expect((await get()).status).toBe(200);
    expect((await get("?deep=0")).status).toBe(200);
    expect(probe).not.toHaveBeenCalled();
  });

  it("antwortet ok, wenn beide antworten", async () => {
    setAllRequired();
    const res = await get("?deep=1");
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ status: "ok" });
    expect(probe).toHaveBeenCalledOnce();
  });

  it("antwortet 503, wenn ein Dienst nicht antwortet, und sagt nicht welcher", async () => {
    setAllRequired();
    probe.mockResolvedValue(false);
    const res = await get("?deep=1");
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ status: "degraded" });
  });

  it("prüft ohne Konfiguration nichts", async () => {
    setAllRequired();
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect((await get("?deep=1")).status).toBe(503);
    expect(probe).not.toHaveBeenCalled();
  });
});
