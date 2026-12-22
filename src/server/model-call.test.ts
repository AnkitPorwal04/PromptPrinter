import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseReadError } from "@/server/supabase/query";
import { ZAI_CONSENT_VERSION } from "@/server/consent";

const reserveServerKeyCall = vi.fn();
const llmConfig = vi.fn();
const selfHostedEndpointActive = vi.fn();
const getUserOverride = vi.fn();
const freePromptsLeft = vi.fn();
const reserveFreeTrialTurn = vi.fn();
const reserveFreeTrialTestRun = vi.fn();

vi.mock("@/server/security/rate-limit", () => ({ reserveServerKeyCall: () => reserveServerKeyCall() }));
vi.mock("@/server/llm", () => ({ llmConfig: () => llmConfig(), selfHostedEndpointActive: () => selfHostedEndpointActive() }));
vi.mock("@/server/byok", () => ({ getUserOverride: () => getUserOverride() }));
vi.mock("@/server/free-trial", () => ({
  freePromptsLeft: () => freePromptsLeft(),
  reserveFreeTrialTurn: () => reserveFreeTrialTurn(),
  reserveFreeTrialTestRun: () => reserveFreeTrialTestRun(),
}));
vi.mock("@/shared/lib/observability", () => ({ captureError: vi.fn() }));

import { reserveModelCall, type ModelCallOptions } from "@/server/model-call";

// Decision table of the chain before every model call: who may call at which cost, and that a refusal gives back what was
// reserved. The two counters stand for the free allowance's slot and the daily budget.
const held = { trial: 0, budget: 0 };
const slot = () => {
  held.trial += 1;
  return { release: async () => void (held.trial -= 1) };
};
const budget = (allowed: boolean) => {
  held.budget += 1;
  return { allowed, release: async () => void (held.budget -= 1) };
};

const consented = { zai_consent: { version: ZAI_CONSENT_VERSION, at: "2026-12-01T00:00:00.000Z" } };
const OWN_KEY = { provider: "openai", apiKey: "k" };
let profile: { data: unknown; error: { message: string } | null };
const checkHourlyLimit = vi.fn();

function call(over: Partial<ModelCallOptions> = {}) {
  const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => profile };
  return reserveModelCall({
    supabase: { from: () => chain } as unknown as ModelCallOptions["supabase"],
    userId: "u1",
    appMetadata: consented,
    m: { byokRequired: "own key", byokUnreadable: "unreadable", consentRequired: "consent" } as ModelCallOptions["m"],
    checkHourlyLimit,
    texts: { tooMany: "too many", budget: "budget", notConfigured: "not configured", unavailable: "unavailable" },
    stubOutsideProduction: true,
    freeTrial: { req: new Request("http://localhost"), budget: "trial budget" },
    ...over,
  });
}

async function refusal(result: Awaited<ReturnType<typeof reserveModelCall>>) {
  if (!(result instanceof Response)) throw new Error("the call was allowed");
  const body = (await result.json()) as { kind?: string; detail?: string; freeTrial?: string };
  return { status: result.status, kind: body.kind, detail: body.detail, freeTrial: body.freeTrial };
}

const testRunOf = { promptHash: "h", used: "used", accountUsed: "account used", notDelivered: "not delivered" };
const testRun = { freeTrial: { req: new Request("http://localhost"), budget: "trial budget", testRunOf } };

beforeEach(() => {
  vi.unstubAllEnvs();
  held.trial = held.budget = 0;
  profile = { data: { plan: "free", is_admin: false }, error: null };
  llmConfig.mockReturnValue({ provider: "zai" });
  selfHostedEndpointActive.mockReturnValue(false);
  getUserOverride.mockResolvedValue(null);
  freePromptsLeft.mockReset().mockResolvedValue(3);
  reserveFreeTrialTurn.mockReset().mockImplementation(async () => slot());
  reserveFreeTrialTestRun.mockReset().mockImplementation(async () => slot());
  reserveServerKeyCall.mockReset().mockImplementation(async () => budget(true));
  checkHourlyLimit.mockReset().mockResolvedValue({ allowed: true, remaining: 1, resetAt: 0 });
});

describe("who may call, and what it reserves", () => {
  it.each<[string, () => void, { trial: number; budget: number; hourly: number }]>([
    ["account in the free allowance", () => {}, { trial: 1, budget: 1, hourly: 1 }],
    ["account with its own key", () => getUserOverride.mockResolvedValue(OWN_KEY), { trial: 0, budget: 0, hourly: 1 }],
    ["admin", () => (profile.data = { plan: "free", is_admin: true }), { trial: 0, budget: 1, hourly: 0 }],
    ["self-hosted endpoint", () => selfHostedEndpointActive.mockReturnValue(true), { trial: 0, budget: 1, hourly: 1 }],
    ["old row with plan pro", () => (profile.data = { plan: "pro", is_admin: false }), { trial: 1, budget: 1, hourly: 1 }],
    ["account without a profile row", () => (profile.data = null), { trial: 1, budget: 1, hourly: 1 }],
  ])("%s", async (_name, arrange, expected) => {
    arrange();
    const result = await call();
    if (result instanceof Response) throw new Error("refused");
    expect({ ...held, hourly: checkHourlyLimit.mock.calls.length }).toEqual(expected);
    expect(result.freeTrial !== null).toBe(expected.trial === 1);
    await result.releaseReservations();
    await result.releaseReservations();
    expect(held).toEqual({ trial: 0, budget: 0 });
  });
});

describe("refusals: status, reason, and nothing stays reserved", () => {
  type Expected = { status: number; kind?: string; detail?: string; freeTrial?: string };
  const pick = (r: Awaited<ReturnType<typeof refusal>>, e: Expected) =>
    Object.fromEntries(Object.keys(e).map((key) => [key, r[key as keyof Expected]]));

  it.each<[string, () => void, Partial<ModelCallOptions>, Expected]>([
    ["own key unreadable", () => getUserOverride.mockResolvedValue("unreadable"), {}, { status: 409, kind: "byokUnreadable" }],
    ["profile unreadable", () => (profile.error = { message: "x" }), {}, { status: 503, detail: "unavailable" }],
    ["own keys not readable", () => getUserOverride.mockRejectedValue(new DatabaseReadError("keys", null)), {}, { status: 503 }],
    ["no allowance offered", () => {}, { freeTrial: undefined }, { status: 403, kind: "byokRequired" }],
    ["allowance unknown", () => freePromptsLeft.mockResolvedValue(null), {}, { status: 403, freeTrial: "unavailable" }],
    ["allowance used up", () => freePromptsLeft.mockResolvedValue(0), {}, { status: 403, freeTrial: "exhausted" }],
    ["no consent", () => {}, { appMetadata: {} }, { status: 403, kind: "consentRequired" }],
    ["used up counts before the consent", () => freePromptsLeft.mockResolvedValue(0), { appMetadata: {} }, { status: 403, kind: "byokRequired" }],
    ["admin without consent", () => (profile.data = { is_admin: true }), { appMetadata: {} }, { status: 403, kind: "consentRequired" }],
    ["allowance's day budget empty", () => reserveFreeTrialTurn.mockResolvedValue("budget"), {}, { status: 403, kind: "freeTrialBudget", detail: "trial budget" }],
    ["last slot taken meanwhile", () => reserveFreeTrialTurn.mockResolvedValue("exhausted"), {}, { status: 403, freeTrial: "exhausted" }],
    ["trial run already used", () => reserveFreeTrialTestRun.mockResolvedValue("used"), testRun, { status: 403, kind: "testRunUsed", detail: "used" }],
    ["trial runs of the account used", () => reserveFreeTrialTestRun.mockResolvedValue("accountUsed"), testRun, { status: 403, kind: "testRunsUsed", detail: "account used" }],
    ["trial run of a foreign prompt", () => reserveFreeTrialTestRun.mockResolvedValue("notDelivered"), testRun, { status: 403, kind: "testRunNotDelivered", detail: "not delivered" }],
    ["hourly limit", () => checkHourlyLimit.mockResolvedValue({ allowed: false, remaining: 0, resetAt: Date.now() }), {}, { status: 429, detail: "too many" }],
    ["daily budget", () => reserveServerKeyCall.mockImplementation(async () => budget(false)), {}, { status: 503, detail: "budget" }],
    ["no provider, no stub allowed", () => llmConfig.mockReturnValue(null), { stubOutsideProduction: false }, { status: 503, detail: "not configured" }],
    ["no provider in production", () => (llmConfig.mockReturnValue(null), vi.stubEnv("NODE_ENV", "production")), {}, { status: 503, detail: "not configured" }],
  ])("%s", async (_name, arrange, over, expected) => {
    arrange();
    expect(pick(await refusal(await call(over)), expected)).toEqual(expected);
    expect(held).toEqual({ trial: 0, budget: 0 });
  });
});

describe("the edges of the rules", () => {
  it("a trial run does not need a prompt left in the allowance", async () => {
    freePromptsLeft.mockResolvedValue(0);
    expect(await call(testRun)).not.toBeInstanceOf(Response);
    expect(reserveFreeTrialTurn).not.toHaveBeenCalled();
  });

  it("the last free prompt still counts, also while the daily budget cannot be read", async () => {
    freePromptsLeft.mockResolvedValue(1);
    reserveServerKeyCall.mockResolvedValue(null);
    expect(await call()).not.toBeInstanceOf(Response);
  });

  it("consent only counts for Z.ai", async () => {
    llmConfig.mockReturnValue({ provider: "gemini" });
    expect(await call({ appMetadata: {} })).not.toBeInstanceOf(Response);
  });

  it("an own key runs without a provider on the server, also in production", async () => {
    llmConfig.mockReturnValue(null);
    vi.stubEnv("NODE_ENV", "production");
    getUserOverride.mockResolvedValue(OWN_KEY);
    expect(await call({ appMetadata: {}, stubOutsideProduction: false })).not.toBeInstanceOf(Response);
  });

  it("the stub answers in development only", async () => {
    llmConfig.mockReturnValue(null);
    expect(await call()).not.toBeInstanceOf(Response);
  });

  it("a programming error is no outage and is not swallowed", async () => {
    getUserOverride.mockRejectedValue(new TypeError("bug"));
    await expect(call()).rejects.toThrow("bug");
  });
});
