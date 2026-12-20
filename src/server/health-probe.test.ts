import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ query: vi.fn(), from: vi.fn(), signal: null as AbortSignal | null }));
const redisState = vi.hoisted(() => ({ client: null as { ping: () => Promise<unknown> } | null }));
const errors = vi.hoisted(() => vi.fn());

vi.mock("@/server/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      db.from(table);
      return {
        select: () => ({
          limit: () => ({
            abortSignal: (signal: AbortSignal) => {
              db.signal = signal;
              return db.query();
            },
          }),
        }),
      };
    },
  }),
}));
vi.mock("@/server/security/redis-client", () => ({
  get redis() {
    return redisState.client;
  },
}));
vi.mock("@/shared/lib/observability", () => ({ captureError: errors }));

const ping = vi.fn();

async function probe() {
  const { dependenciesReachable } = await import("./health-probe");
  return dependenciesReachable;
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  db.query.mockReset().mockResolvedValue({ data: [], error: null });
  db.from.mockReset();
  db.signal = null;
  ping.mockReset().mockResolvedValue("PONG");
  errors.mockReset();
  redisState.client = { ping };
});

afterEach(() => {
  vi.useRealTimers();
});

describe("dependenciesReachable", () => {
  it("ist wahr, wenn Datenbank und Redis antworten", async () => {
    await expect((await probe())()).resolves.toBe(true);
    expect(db.from).toHaveBeenCalledWith("profiles");
    expect(ping).toHaveBeenCalledOnce();
    expect(errors).not.toHaveBeenCalled();
  });

  it("ist falsch, wenn die Datenbank einen Fehler meldet", async () => {
    db.query.mockResolvedValue({ data: null, error: { message: "paused" } });
    await expect((await probe())()).resolves.toBe(false);
    expect(errors).toHaveBeenCalledWith("health.dependency_unreachable", { message: "paused" }, { dependency: "database" });
  });

  it("ist falsch, wenn Redis nicht antwortet", async () => {
    ping.mockRejectedValue(new Error("down"));
    await expect((await probe())()).resolves.toBe(false);
    expect(errors).toHaveBeenCalledWith("health.dependency_unreachable", expect.any(Error), { dependency: "redis" });
  });

  it("wartet auf einen hängenden Dienst nur zwei Sekunden und bricht die Abfrage ab", async () => {
    db.query.mockReturnValue(new Promise(() => {}));
    ping.mockReturnValue(new Promise(() => {}));
    const seen = vi.fn();
    void (await probe())().then(seen);

    await vi.advanceTimersByTimeAsync(1999);
    expect(seen).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(seen).toHaveBeenCalledWith(false);
    expect(db.signal?.aborted).toBe(true);
  });

  it("fragt ohne Redis-Client nur die Datenbank", async () => {
    redisState.client = null;
    await expect((await probe())()).resolves.toBe(true);
    expect(ping).not.toHaveBeenCalled();
    expect(db.query).toHaveBeenCalledOnce();
  });

  it("fragt innerhalb von zehn Sekunden nicht noch einmal, danach wieder", async () => {
    const reachable = await probe();
    await Promise.all([reachable(), reachable()]);
    await vi.advanceTimersByTimeAsync(9999);
    await reachable();
    expect(db.query).toHaveBeenCalledOnce();
    expect(ping).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(1);
    await reachable();
    expect(db.query).toHaveBeenCalledTimes(2);
  });
});
