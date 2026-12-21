import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Security-Audit finding M-4. The module reads its config at import time, so
// each test sets the environment and then re-imports it fresh.
const WEBHOOK = "https://hooks.example.test/abc";

async function loadAlerting(env: Record<string, string | undefined>) {
  vi.resetModules();
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return import("./alerting");
}

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  process.env = { ...originalEnv };
  vi.unstubAllGlobals();
});

describe("dispatchAlert", () => {
  it("does nothing when no webhook is configured", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { dispatchAlert } = await loadAlerting({
      ALERT_WEBHOOK_URL: undefined,
      UPSTASH_REDIS_REST_URL: undefined,
      UPSTASH_REDIS_REST_TOKEN: undefined,
    });

    await dispatchAlert("error", "chat.turn_failed", { userId: "u1" });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("posts the event to the configured webhook", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    const { dispatchAlert } = await loadAlerting({
      ALERT_WEBHOOK_URL: WEBHOOK,
      UPSTASH_REDIS_REST_URL: undefined,
      UPSTASH_REDIS_REST_TOKEN: undefined,
    });

    await dispatchAlert("error", "chat.turn_failed", { userId: "u1" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(WEBHOOK);
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body).toMatchObject({
      level: "error",
      event: "chat.turn_failed",
      context: { userId: "u1" },
    });
  });

  // A provider outage produces one captureError per request. Without a throttle
  // the webhook would fire thousands of times and get muted by a human —
  // exactly when it matters most.
  it("throttles repeats of the same event", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    const { dispatchAlert } = await loadAlerting({
      ALERT_WEBHOOK_URL: WEBHOOK,
      UPSTASH_REDIS_REST_URL: undefined,
      UPSTASH_REDIS_REST_TOKEN: undefined,
    });

    for (let i = 0; i < 5; i++) {
      await dispatchAlert("error", "chat.turn_failed", {});
    }

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  // Keyed per event name, so a chat outage muting itself must not suppress an
  // unrelated spend-guard alert.
  it("throttles per event, not globally", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    const { dispatchAlert } = await loadAlerting({
      ALERT_WEBHOOK_URL: WEBHOOK,
      UPSTASH_REDIS_REST_URL: undefined,
      UPSTASH_REDIS_REST_TOKEN: undefined,
    });

    await dispatchAlert("error", "chat.turn_failed", {});
    await dispatchAlert("error", "chat.turn_failed", {});
    await dispatchAlert("warning", "spend_guard.budget_exhausted", {});

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  // Alerting sits on a request path. A broken endpoint must never surface as a
  // failed chat turn.
  it("swallows a failing webhook instead of throwing", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("network down"));
    vi.stubGlobal("fetch", fetchMock);
    const { dispatchAlert } = await loadAlerting({
      ALERT_WEBHOOK_URL: WEBHOOK,
      UPSTASH_REDIS_REST_URL: undefined,
      UPSTASH_REDIS_REST_TOKEN: undefined,
    });

    await expect(dispatchAlert("error", "chat.turn_failed", {})).resolves.toBeUndefined();
  });
});

describe("dispatchAlert mit Upstash", () => {
  afterEach(() => {
    vi.doUnmock("@/server/security/redis-client");
  });

  /** Loads alerting.ts with this shared client. */
  function loadWithRedis(set: ReturnType<typeof vi.fn>) {
    vi.doMock("@/server/security/redis-client", () => ({ redis: { set } }));
    return loadAlerting({ ALERT_WEBHOOK_URL: WEBHOOK });
  }

  it("belegt das Mute-Fenster im gemeinsamen Client und schweigt, solange es steht", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    const set = vi.fn().mockResolvedValueOnce("OK").mockResolvedValue(null);
    const { dispatchAlert } = await loadWithRedis(set);

    await dispatchAlert("error", "chat.turn_failed", {});
    await dispatchAlert("error", "chat.turn_failed", {});

    expect(set).toHaveBeenCalledWith("alert-muted:chat.turn_failed", "1", { nx: true, ex: 15 * 60 });
    expect(set).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("meldet trotzdem, wenn Upstash scheitert: doppelt ist besser als gar nicht", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    const { dispatchAlert } = await loadWithRedis(vi.fn().mockRejectedValue(new Error("down")));

    await dispatchAlert("error", "chat.turn_failed", {});

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("alertingConfigured", () => {
  it("is false without a webhook", async () => {
    const { alertingConfigured } = await loadAlerting({ ALERT_WEBHOOK_URL: undefined });
    expect(alertingConfigured()).toBe(false);
  });

  it("is true with one", async () => {
    const { alertingConfigured } = await loadAlerting({ ALERT_WEBHOOK_URL: WEBHOOK });
    expect(alertingConfigured()).toBe(true);
  });

  // A whitespace-only value made the admin page report "alert set up" although every call silently failed (fetch(" ")).
  it("is false for an empty or whitespace-only value", async () => {
    for (const blank of ["", "   ", "\n"]) {
      const { alertingConfigured } = await loadAlerting({ ALERT_WEBHOOK_URL: blank });
      expect(alertingConfigured(), JSON.stringify(blank)).toBe(false);
    }
  });
});

describe("dispatchAlert mit einem Wert aus nur Leerzeichen", () => {
  it("ruft nichts auf", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { dispatchAlert } = await loadAlerting({
      ALERT_WEBHOOK_URL: "   ",
      UPSTASH_REDIS_REST_URL: undefined,
      UPSTASH_REDIS_REST_TOKEN: undefined,
    });

    await dispatchAlert("error", "chat.turn_failed", {});

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("schneidet Leerraum um eine echte Adresse ab", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    const { dispatchAlert } = await loadAlerting({
      ALERT_WEBHOOK_URL: `${WEBHOOK}\n`,
      UPSTASH_REDIS_REST_URL: undefined,
      UPSTASH_REDIS_REST_TOKEN: undefined,
    });

    await dispatchAlert("error", "chat.turn_failed", {});

    expect(fetchMock.mock.calls[0][0]).toBe(WEBHOOK);
  });
});
