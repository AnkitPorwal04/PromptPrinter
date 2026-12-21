import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { MAX_CHAT_BODY_BYTES } from "@/server/http/request-body";
import { ZAI_CONSENT_VERSION } from "@/server/consent";

// An account that consented to the transfer to Z.ai (server/consent.ts): without it the server-key path answers 403
// consentRequired. The behaviour without consent stands in consent.test.ts and in the route's "Consent to the transfer to Z.ai" section.
const consented = { zai_consent: { version: ZAI_CONSENT_VERSION, at: "2026-10-17T00:00:00.000Z" } };

// Guards the fix for QA finding S-1: /api/chat used to serve anonymous callers,
// which skipped the whole server-key access check (it hangs off `userId`) and ran
// straight against the server's own provider key, bounded only by an hourly
// limit keyed on a caller-controlled header. These tests exist so that path
// cannot quietly come back — an anonymous request must never reach the model.

const getUser = vi.fn();
const createClient = vi.fn();
const rateLimit = vi.fn();
const rateLimitKey = vi.fn();
const reserveServerKeyCall = vi.fn();
const getUserOverride = vi.fn();
const chatCompleteStream = vi.fn();
const llmConfig = vi.fn();

// Per-table canned results. PostgREST builders are thenable and every filter
// method returns the builder itself, so one shape covers select/insert/update
// chains alike: `await from("x").select().eq()` and `.maybeSingle()` both
// resolve to the same object, and each call site destructures the field it
// wants (data / error / count).
const tableResults: Record<string, { data?: unknown; error?: unknown; count?: number }> = {};
// Every .from(table) call gets a fresh builder (see supabaseStub below), so a
// plain vi.fn() on the chain can't accumulate calls across them. Recorded
// here instead, keyed by table, for the one thing route.ts actually writes
// content into (QA finding F-8's own regression target: what project_id
// ends up in the conversations insert).
const insertCalls: Record<string, unknown[]> = {};
// Likewise for deletions: a question is taken back again on a provider error, and without this counter a missing delete in the
// stub would silently fall through rollbackTurn's try/catch.
const deleteCalls: Record<string, number> = {};
// The eq filters per table: the canned results know no filters, so this pins what was asked for.
const eqCalls: Record<string, [string, unknown][]> = {};

function builder(table: string) {
  const result = () => tableResults[table] ?? { data: null, error: null, count: 0 };
  const chain: Record<string, unknown> = {
    maybeSingle: vi.fn(async () => result()),
    single: vi.fn(async () => result()),
    then: (resolve: (v: unknown) => unknown) => resolve(result()),
  };
  for (const method of ["select", "gte", "is", "order", "limit", "update"]) {
    chain[method] = vi.fn(() => chain);
  }
  chain.eq = vi.fn((column: string, value: unknown) => {
    (eqCalls[table] ??= []).push([column, value]);
    return chain;
  });
  chain.insert = vi.fn((row: unknown) => {
    (insertCalls[table] ??= []).push(row);
    return chain;
  });
  chain.delete = vi.fn(() => {
    deleteCalls[table] = (deleteCalls[table] ?? 0) + 1;
    return chain;
  });
  return chain;
}

const supabaseStub = {
  auth: { getUser },
  from: (table: string) => builder(table),
  storage: { from: () => ({ download: async () => ({ data: null, error: new Error("n/a") }) }) },
};

vi.mock("@/server/supabase/server", () => ({
  createClient: () => createClient(),
  createClientForRequest: () => createClient(),
}));
vi.mock("@/server/security/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/security/rate-limit")>();
  return {
    ...actual,
    rateLimit: (...a: unknown[]) => rateLimit(...a),
    rateLimitKey: (...a: unknown[]) => rateLimitKey(...a),
    reserveServerKeyCall: (...a: unknown[]) => reserveServerKeyCall(...a),
  };
});
vi.mock("@/server/byok", () => ({ getUserOverride: (...a: unknown[]) => getUserOverride(...a) }));
// The free allowance (server/free-trial.ts): default is an account with two free prompts left, whose turn gets the place
// `trialSlot`. The tests of a used-up allowance set both themselves.
const freePromptsLeft = vi.fn();
const reserveFreeTrialTurn = vi.fn();
const freeTrialSlot = (promptsLeft = 2) => ({
  release: vi.fn().mockResolvedValue(undefined),
  promptDelivered: vi.fn().mockResolvedValue(promptsLeft - 1),
  promptsLeft: vi.fn().mockResolvedValue(promptsLeft),
});
let trialSlot = freeTrialSlot();
vi.mock("@/server/free-trial", () => ({
  freePromptsLeft: (...a: unknown[]) => freePromptsLeft(...a),
  reserveFreeTrialTurn: (...a: unknown[]) => reserveFreeTrialTurn(...a),
}));

// Mocked so the test never pulls in the three provider SDKs, and so "did the
// model get called" is directly assertable. classifyLlmFailure/LlmEmptyReplyError
// stay real (importOriginal) — route.ts's U-4 mapping (raw provider errors →
// German text) is worth exercising against the actual classifier, not a stub.
vi.mock("@/server/llm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/llm")>();
  return {
    ...actual,
    chatCompleteStream: (...a: unknown[]) => chatCompleteStream(...a),
    llmConfig: () => llmConfig(),
  };
});

// The texts in these tests are the German ones: the cookie selects the German dictionary, without it the route answers in English
// (DEFAULT_LOCALE).
function req(
  body: unknown = { messages: [{ role: "user", content: "Hi" }] },
  signal?: AbortSignal
) {
  return new Request("https://promptprinter.app/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "pp-locale=de" },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  });
}

async function readSse(res: Response): Promise<string> {
  return await res.text();
}

describe("POST /api/chat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const table of Object.keys(insertCalls)) delete insertCalls[table];
    for (const table of Object.keys(eqCalls)) delete eqCalls[table];
    for (const table of Object.keys(deleteCalls)) delete deleteCalls[table];
    createClient.mockResolvedValue(supabaseStub);
    getUser.mockResolvedValue({ data: { user: { id: "user-1", app_metadata: consented } } });
    rateLimit.mockResolvedValue({ allowed: true, remaining: 119, resetAt: Date.now() + 1000 });
    rateLimitKey.mockReturnValue("u:user-1");
    reserveServerKeyCall.mockResolvedValue(null);
    getUserOverride.mockResolvedValue(null);
    trialSlot = freeTrialSlot();
    freePromptsLeft.mockResolvedValue(2);
    reserveFreeTrialTurn.mockResolvedValue(trialSlot);
    llmConfig.mockReturnValue({ provider: "zai", model: "glm-4.5-air" });
    chatCompleteStream.mockImplementation(async function* () {
      yield "Hallo";
    });
    // An account without its own key in the free allowance: the usual way onto the server key, with consent, hourly limit and daily
    // budget. Almost none of these tests is about access itself, they only need an account that gets to the model; access stands
    // expressly in describe("limits") below.
    tableResults.profiles = { data: { plan: "free", is_admin: false } };
    tableResults.messages = { data: { id: "msg-1" }, error: null, count: 3 };
    tableResults.conversations = { data: { id: "conv-1" }, error: null };
    tableResults.projects = { data: null, error: null };
    tableResults.saved_prompts = { data: null, error: null };
    tableResults.project_files = { data: [], error: null };
  });

  describe("Zustimmung zur Übermittlung an Z.ai (Rechts-Audit R-1)", () => {
    const withoutConsent = (appMetadata: unknown) =>
      getUser.mockResolvedValue({ data: { user: { id: "user-1", app_metadata: appMetadata } } });

    it("verweigert einen Zug auf dem Z.ai-Server-Key ohne Zustimmung mit 403 consentRequired, ohne Modell und ohne Reservierung", async () => {
      withoutConsent({});

      const res = await POST(req());

      expect(res.status).toBe(403);
      expect((await res.json()).kind).toBe("consentRequired");
      expect(chatCompleteStream).not.toHaveBeenCalled();
      expect(reserveFreeTrialTurn).not.toHaveBeenCalled();
      expect(reserveServerKeyCall).not.toHaveBeenCalled();
      expect(rateLimit).not.toHaveBeenCalled();
    });

    it("zählt eine Zustimmung zu einer älteren Fassung des Hinweises nicht", async () => {
      withoutConsent({ zai_consent: { version: "2020-01-01", at: "2020-01-01T00:00:00.000Z" } });

      const res = await POST(req());

      expect(res.status).toBe(403);
      expect((await res.json()).kind).toBe("consentRequired");
    });

    it("lässt einen Zug mit Zustimmung durch", async () => {
      const res = await POST(req());

      expect(res.status).toBe(200);
      expect(chatCompleteStream).toHaveBeenCalledTimes(1);
    });

    it("braucht sie nicht mit eigenem Key: der geht nie an Z.ai", async () => {
      withoutConsent({});
      getUserOverride.mockResolvedValue({ provider: "anthropic", apiKey: "k" });

      const res = await POST(req());

      expect(res.status).toBe(200);
    });

    it("braucht sie nicht, wenn der Server-Anbieter nicht Z.ai ist", async () => {
      withoutConsent({});
      llmConfig.mockReturnValue({ provider: "gemini", model: "gemini-3.5-flash" });

      const res = await POST(req());

      expect(res.status).toBe(200);
    });

    it("braucht sie ohne Server-Key (Entwicklung, Stub) nicht", async () => {
      withoutConsent({});
      llmConfig.mockReturnValue(null);

      const res = await POST(req());

      expect(res.status).toBe(200);
    });

    it("lässt ein Konto ohne Key und ohne Gratis-Prompts bei byokRequired, nicht bei der Zustimmung", async () => {
      withoutConsent({});
      freePromptsLeft.mockResolvedValue(0);

      const res = await POST(req());

      expect(res.status).toBe(403);
      expect((await res.json()).kind).toBe("byokRequired");
    });

    it("gilt auch für Admins: die Übermittlung ist dieselbe", async () => {
      withoutConsent({});
      tableResults.profiles = { data: { plan: "free", is_admin: true } };

      const res = await POST(req());

      expect(res.status).toBe(403);
      expect((await res.json()).kind).toBe("consentRequired");
    });
  });

  describe("authentication (QA finding S-1)", () => {
    it("rejects an anonymous request with 401 and never calls the model", async () => {
      getUser.mockResolvedValue({ data: { user: null } });

      const res = await POST(req());

      expect(res.status).toBe(401);
      expect(chatCompleteStream).not.toHaveBeenCalled();
    });

    it("does not consume rate limit or quota for an anonymous request", async () => {
      getUser.mockResolvedValue({ data: { user: null } });

      await POST(req());

      expect(rateLimit).not.toHaveBeenCalled();
      expect(reserveFreeTrialTurn).not.toHaveBeenCalled();
    });

    it("treats a failing auth lookup as signed-out rather than anonymous-allowed", async () => {
      getUser.mockRejectedValue(new Error("auth service down"));

      const res = await POST(req());

      expect(res.status).toBe(401);
      expect(chatCompleteStream).not.toHaveBeenCalled();
    });

    it("returns 503 instead of running on the server key when Supabase is unavailable", async () => {
      createClient.mockRejectedValue(new Error("no supabase configured"));

      const res = await POST(req());

      expect(res.status).toBe(503);
      expect(chatCompleteStream).not.toHaveBeenCalled();
    });

    it("buckets the rate limit by user id, never by a request header", async () => {
      await POST(req());

      expect(rateLimitKey).toHaveBeenCalledWith(expect.anything(), "chat", "user-1");
    });
  });

  describe("signed-in happy path", () => {
    it("streams the reply as SSE", async () => {
      const res = await POST(req());

      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/event-stream");
      const body = await readSse(res);
      expect(body).toContain("event: delta");
      expect(body).toContain("Hallo");
      expect(body).toContain("event: done");
    });

    it("kennzeichnet den Strom maschinenlesbar als KI-erzeugt (EU-KI-Verordnung Art. 50 Abs. 2)", async () => {
      const res = await POST(req());

      expect(res.headers.get("x-ai-generated")).toBe("true");
    });

    it("falls back to the stub reply when no provider is configured", async () => {
      llmConfig.mockReturnValue(null);

      const body = await readSse(await POST(req()));

      expect(chatCompleteStream).not.toHaveBeenCalled();
      expect(body).toContain("Demo-Antwort");
    });
  });

  // QA finding C-8: an unconfigured production deploy used to answer every
  // user with the stub template — a plausible-looking placeholder — instead
  // of failing visibly. NODE_ENV defaults to "test" for the rest of this file,
  // so these are the only cases that exercise the production branch.
  describe("unconfigured in production (QA finding C-8)", () => {
    const originalNodeEnv = process.env.NODE_ENV;
    afterEach(() => {
      vi.stubEnv("NODE_ENV", originalNodeEnv ?? "test");
    });

    it("refuses with 503 instead of answering with the stub template", async () => {
      vi.stubEnv("NODE_ENV", "production");
      llmConfig.mockReturnValue(null);

      const res = await POST(req());

      expect(res.status).toBe(503);
      expect(chatCompleteStream).not.toHaveBeenCalled();
      const json = (await res.json()) as { detail: string };
      expect(json.detail).not.toContain("Demo-Antwort");
    });

    it("releases any held reservation when refusing", async () => {
      vi.stubEnv("NODE_ENV", "production");
      llmConfig.mockReturnValue(null);
      const release = vi.fn().mockResolvedValue(undefined);
      reserveServerKeyCall.mockResolvedValue({ allowed: true, release });

      await POST(req());

      expect(trialSlot.release).toHaveBeenCalled();
      expect(release).toHaveBeenCalled();
    });

    it("still answers for real once a provider is configured", async () => {
      vi.stubEnv("NODE_ENV", "production");
      // llmConfig already returns a real provider via the shared beforeEach.

      const res = await POST(req());

      expect(res.status).toBe(200);
      expect(chatCompleteStream).toHaveBeenCalled();
    });

    it("still answers for real on a BYOK override, even with no server provider", async () => {
      vi.stubEnv("NODE_ENV", "production");
      llmConfig.mockReturnValue(null);
      getUserOverride.mockResolvedValue({ provider: "anthropic", apiKey: "sk-test" });

      const res = await POST(req());

      expect(res.status).toBe(200);
      expect(chatCompleteStream).toHaveBeenCalled();
    });
  });

  describe("limits", () => {
    // Free has zero server-key allowance of its own, by design (plans.ts): past the free trial an account without
    // a BYOK key is turned away before anything is reserved, with a message that says "bring your own key".
    it("blocks an account without a BYOK key and without free prompts left, before reserving anything", async () => {
      freePromptsLeft.mockResolvedValue(0);

      const res = await POST(req());
      const json = (await res.json()) as { detail: string; kind: string; freeTrial: string };

      expect(res.status).toBe(403);
      expect(json).toMatchObject({ kind: "byokRequired", freeTrial: "exhausted" });
      expect(chatCompleteStream).not.toHaveBeenCalled();
      expect(reserveFreeTrialTurn).not.toHaveBeenCalled();
      expect(rateLimit).not.toHaveBeenCalled();
      expect(reserveServerKeyCall).not.toHaveBeenCalled();
      expect(json.detail).toContain("eigenen KI-Key");
    });

    // The core promise of the new model: Free plus a BYOK key is not merely
    // "also allowed", it is the ONLY way Free ever reaches the model at all.
    it("lets Free through when a BYOK key is configured, without touching the free trial", async () => {
      getUserOverride.mockResolvedValue({ provider: "anthropic", apiKey: "sk-test" });

      const res = await POST(req());

      expect(res.status).toBe(200);
      expect(chatCompleteStream).toHaveBeenCalled();
      expect(freePromptsLeft).not.toHaveBeenCalled();
      expect(reserveFreeTrialTurn).not.toHaveBeenCalled();
    });

    it("lets a BYOK account through even once its free trial is used up", async () => {
      getUserOverride.mockResolvedValue({ provider: "anthropic", apiKey: "sk-test" });
      freePromptsLeft.mockResolvedValue(0);
      reserveFreeTrialTurn.mockResolvedValue("exhausted");

      const res = await POST(req());

      expect(res.status).toBe(200);
      expect(chatCompleteStream).toHaveBeenCalled();
    });

    // A row with plan = 'pro' stays in the database, the code no longer reads the value (shared/lib/plans.ts): it is Free, so it
    // doesn't open the server key without free allowance and doesn't crash.
    describe("altes Konto mit plan = 'pro' ohne eigenen Key", () => {
      beforeEach(() => {
        tableResults.profiles = { data: { plan: "pro", is_admin: false } };
      });

      it("chattet im Gratis-Rahmen wie Free, mit Stundengrenze", async () => {
        const res = await POST(req());
        const body = await readSse(res);

        expect(res.status).toBe(200);
        expect(body).toContain("event: done");
        expect(body).toContain("\"freePromptsLeft\":2");
        expect(reserveFreeTrialTurn).toHaveBeenCalledTimes(1);
        expect(rateLimit).toHaveBeenCalledTimes(1);
      });

      it("bekommt nach dem Gratis-Rahmen byokRequired statt des Server-Keys", async () => {
        freePromptsLeft.mockResolvedValue(0);

        const res = await POST(req());

        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ kind: "byokRequired", plan: "free", freeTrial: "exhausted" });
        expect(reserveServerKeyCall).not.toHaveBeenCalled();
        expect(chatCompleteStream).not.toHaveBeenCalled();
      });
    });

    describe("Gratis-Rahmen (Free ohne Key, server/free-trial.ts)", () => {
      const slot = (promptsLeft = 2) => ({
        release: vi.fn().mockResolvedValue(undefined),
        promptDelivered: vi.fn().mockResolvedValue(promptsLeft - 1),
        promptsLeft: vi.fn().mockResolvedValue(promptsLeft),
      });
      it("läuft auf dem Server-Key und zählt einen fertigen Prompt", async () => {
        const s = slot();
        reserveFreeTrialTurn.mockResolvedValue(s);
        chatCompleteStream.mockImplementation(async function* () {
          yield "Hier ist dein Prompt:\n\n```text\nRolle: Du bist ...\n```";
        });

        const res = await POST(req());
        const body = await readSse(res);

        expect(res.status).toBe(200);
        expect(chatCompleteStream).toHaveBeenCalledTimes(1);
        expect(reserveFreeTrialTurn).toHaveBeenCalledTimes(1);
        expect(reserveServerKeyCall).toHaveBeenCalledTimes(1);
        expect(s.promptDelivered).toHaveBeenCalledTimes(1);
        expect(body).toContain("\"freePromptsLeft\":1");
      });

      it("zählt einen fertigen Prompt auch, wenn der Zug danach gestoppt wird", async () => {
        const s = slot();
        reserveFreeTrialTurn.mockResolvedValue(s);
        const controller = new AbortController();
        chatCompleteStream.mockImplementation(async function* () {
          yield "Hier ist dein Prompt:\n\n```text\nRolle: Du bist ...\n```\n\nNoch ein";
          controller.abort();
          throw new DOMException("aborted", "AbortError");
        });

        await readSse(await POST(req(undefined, controller.signal)));

        expect(s.release).not.toHaveBeenCalled();
        expect(s.promptDelivered).toHaveBeenCalledWith("Rolle: Du bist ...");
      });

      it("zählt einen Stopp vor dem Ende des Codeblocks nicht als Prompt", async () => {
        const s = slot();
        reserveFreeTrialTurn.mockResolvedValue(s);
        const controller = new AbortController();
        chatCompleteStream.mockImplementation(async function* () {
          yield "Hier ist dein Prompt:\n\n```text\nRolle: Du";
          controller.abort();
          throw new DOMException("aborted", "AbortError");
        });

        await readSse(await POST(req(undefined, controller.signal)));

        expect(s.promptDelivered).not.toHaveBeenCalled();
      });

      it("sagt nichts über die übrigen Prompts, wenn der Stand nicht lesbar ist, statt 0", async () => {
        const s = slot();
        s.promptsLeft.mockResolvedValue(undefined);
        reserveFreeTrialTurn.mockResolvedValue(s);

        const body = await readSse(await POST(req()));

        expect(body).toContain("event: done");
        expect(body).not.toContain("freePromptsLeft");
      });

      it("zählt eine Rückfrage nicht als Prompt", async () => {
        const s = slot();
        reserveFreeTrialTurn.mockResolvedValue(s);

        const body = await readSse(await POST(req()));

        expect(s.promptDelivered).not.toHaveBeenCalled();
        expect(body).toContain("\"freePromptsLeft\":2");
      });

      it("braucht vorher die Zustimmung zur Übermittlung an Z.ai, ohne etwas zu reservieren", async () => {
        getUser.mockResolvedValue({ data: { user: { id: "user-1", app_metadata: {} } } });

        const res = await POST(req());

        expect(res.status).toBe(403);
        expect((await res.json()).kind).toBe("consentRequired");
        expect(reserveFreeTrialTurn).not.toHaveBeenCalled();
      });

      it("sagt freeTrialBudget, wenn der Rahmen heute aufgebraucht ist", async () => {
        reserveFreeTrialTurn.mockResolvedValue("budget");

        const res = await POST(req());
        const json = (await res.json()) as { kind: string; detail: string };

        expect(res.status).toBe(403);
        expect(json.kind).toBe("freeTrialBudget");
        expect(json.detail).toContain("heute");
        expect(chatCompleteStream).not.toHaveBeenCalled();
      });

      it("gibt den Platz zurück, wenn der Anbieter scheitert", async () => {
        const s = slot();
        reserveFreeTrialTurn.mockResolvedValue(s);
        chatCompleteStream.mockImplementation(async function* () {
          throw new Error("boom");
        });

        await readSse(await POST(req()));

        expect(s.release).toHaveBeenCalled();
        expect(s.promptDelivered).not.toHaveBeenCalled();
      });

      it("gibt den Platz zurück, wenn das Stundenlimit danach ablehnt", async () => {
        const s = slot();
        reserveFreeTrialTurn.mockResolvedValue(s);
        rateLimit.mockResolvedValue({ allowed: false, remaining: 0, resetAt: Date.now() + 1000 });

        const res = await POST(req());

        expect(res.status).toBe(429);
        expect(s.release).toHaveBeenCalled();
      });
    });

    it("rejects with 429 once the hourly rate limit is exceeded", async () => {
      rateLimit.mockResolvedValue({ allowed: false, remaining: 0, resetAt: Date.now() + 60_000 });

      const res = await POST(req());

      expect(res.status).toBe(429);
      expect(chatCompleteStream).not.toHaveBeenCalled();
    });

    it("skips the hourly rate limit for admin accounts", async () => {
      tableResults.profiles = { data: { plan: "free", is_admin: true } };

      const res = await POST(req());

      expect(rateLimit).not.toHaveBeenCalled();
      expect(res.status).toBe(200);
    });
  });

  // QA finding S-1, step 4: a global ceiling on the operator's own key, so the
  // next hole nobody has found yet is bounded by one day's budget instead of
  // by nothing at all.
  describe("global daily server-key budget", () => {
    const release = vi.fn().mockResolvedValue(undefined);

    it("refuses with 503 once the daily budget is spent, without calling the model", async () => {
      reserveServerKeyCall.mockResolvedValue({ allowed: false, release });

      const res = await POST(req());

      expect(res.status).toBe(503);
      expect(chatCompleteStream).not.toHaveBeenCalled();
    });

    it("hands the slot back when it refuses, so denied requests can't drain the budget", async () => {
      release.mockClear();
      reserveServerKeyCall.mockResolvedValue({ allowed: false, release });

      await POST(req());

      expect(release).toHaveBeenCalled();
    });

    it("never charges the budget for a BYOK call, which spends the user's own key", async () => {
      getUserOverride.mockResolvedValue({ provider: "anthropic", apiKey: "sk-test" });
      reserveServerKeyCall.mockResolvedValue({ allowed: false, release });

      const res = await POST(req());

      expect(reserveServerKeyCall).not.toHaveBeenCalled();
      expect(res.status).toBe(200);
    });

    it("applies to admins too, since it caps spend rather than rationing users", async () => {
      tableResults.profiles = { data: { plan: "free", is_admin: true } };
      reserveServerKeyCall.mockResolvedValue({ allowed: false, release });

      const res = await POST(req());

      expect(res.status).toBe(503);
    });

    it("hands the slot back when the model call fails, so a failed turn costs nothing", async () => {
      release.mockClear();
      reserveServerKeyCall.mockResolvedValue({ allowed: true, release });
      chatCompleteStream.mockImplementation(async function* () {
        throw new Error("provider down");
      });

      const body = await readSse(await POST(req()));

      expect(body).toContain("event: error");
      expect(release).toHaveBeenCalled();
    });

    it("proceeds normally when Redis is unavailable, rather than blocking chat", async () => {
      reserveServerKeyCall.mockResolvedValue(null);

      const res = await POST(req());

      expect(res.status).toBe(200);
    });
  });

  // QA finding U-4: a failed model call used to embed err.message straight
  // into the client-visible detail — raw English provider text carrying the
  // model/provider name and HTTP status. classifyLlmFailure now buckets it
  // and the route sends only a German, non-leaking message.
  describe("provider failure text (QA finding U-4)", () => {
    it("maps a rate-limit style provider error to German, without the raw text", async () => {
      chatCompleteStream.mockImplementation(async function* () {
        throw new Error("Z.ai 429: Rate limit exceeded for model glm-4.5-air");
      });

      const body = await readSse(await POST(req()));

      expect(body).toContain("überlastet");
      expect(body).not.toContain("glm-4.5-air");
      expect(body).not.toContain("Z.ai 429");
    });

    // llm-retry.ts: a transient failure is retried inside the model call. The
    // browser hears about it, so it can say "this is taking a little longer"
    // instead of showing a spinner that looks stuck, and the turn still
    // finishes normally.
    it("tells the browser an attempt is being retried, before the first word", async () => {
      chatCompleteStream.mockImplementation(async function* (opts: {
        onRetry?: (e: { failedAttempt: number; maxAttempts: number }) => void;
      }) {
        opts.onRetry?.({ failedAttempt: 1, maxAttempts: 3 });
        yield "Hallo";
      });

      const body = await readSse(await POST(req()));

      expect(body).toContain("event: status");
      expect(body).toContain('"phase":"retrying"');
      expect(body).toContain('"attempt":2');
      expect(body.indexOf("event: status")).toBeLessThan(body.indexOf("event: delta"));
      expect(body).toContain("event: done");
      expect(body).not.toContain("event: error");
    });

    it("never sends a status event when nothing needed a retry", async () => {
      const body = await readSse(await POST(req()));
      expect(body).not.toContain("event: status");
    });

    it("maps an empty reply to German", async () => {
      chatCompleteStream.mockImplementation(async function* () {
        yield "";
      });

      const body = await readSse(await POST(req()));

      expect(body).toContain("event: error");
      expect(body).toContain("keine Antwort geliefert");
    });

    it("falls back to a generic German message for an unrecognized failure", async () => {
      chatCompleteStream.mockImplementation(async function* () {
        throw new Error("something odd happened");
      });

      const body = await readSse(await POST(req()));

      expect(body).toContain("schiefgelaufen");
      expect(body).not.toContain("something odd happened");
    });
  });

  describe("long-running transcripts (QA finding F-1)", () => {
    // Alternating roles, ending on a user turn — the shape the client actually
    // posts. 81 entries is far past the old hard cap of 50.
    const longTranscript = Array.from({ length: 81 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: `Nachricht ${i}`,
    }));

    it("accepts a transcript far past the cap instead of 400ing forever", async () => {
      const res = await POST(req({ messages: longTranscript }));

      expect(res.status).toBe(200);
      expect(chatCompleteStream).toHaveBeenCalled();
    });

    it("forwards only the newest turns to the model, keeping the current one last", async () => {
      await POST(req({ messages: longTranscript }));

      const sent = chatCompleteStream.mock.calls[0][0] as { messages: { content: string }[] };
      // 11, not 12 (CHAT_HISTORY_LIMIT): a straight slice(-12) of this
      // alternating, user-ending transcript starts on an assistant turn (see
      // the next test, K-3), so one leading entry is dropped to keep the
      // window valid for every provider.
      expect(sent.messages).toHaveLength(11);
      expect(sent.messages.at(-1)?.content).toBe("Nachricht 80");
    });

    // K-3: CHAT_HISTORY_LIMIT (12) is even, and the newest
    // turn is always role "user" — counting back 12 from there lands on
    // "assistant" for EVERY transcript past the limit, not just some of them.
    // Anthropic's Messages API rejects any request that doesn't start with a
    // user message, so every BYOK-Anthropic chat (Free requires BYOK) died
    // for good on its 7th turn. Z.ai/OpenAI happen to tolerate it, which is
    // exactly why this went unnoticed on the default provider.
    it("never starts the forwarded window on an assistant turn", async () => {
      await POST(req({ messages: longTranscript }));

      const sent = chatCompleteStream.mock.calls[0][0] as { messages: { role: string }[] };
      expect(sent.messages[0]?.role).toBe("user");
    });

    it("still rejects an empty transcript", async () => {
      const res = await POST(req({ messages: [] }));
      expect(res.status).toBe(400);
    });
  });

  describe("long assistant replies (QA finding F-2)", () => {
    it("accepts a replayed reply far longer than a user message may be", async () => {
      // ~24k characters is what DEFAULT_MAX_OUTPUT_TOKENS (6144) actually
      // produces — the shape of a good, complete prompt, and three times the
      // user ceiling that used to be applied to it as well.
      const res = await POST(
        req({
          messages: [
            { role: "user", content: "Baue mir eine Todo-App" },
            { role: "assistant", content: "P".repeat(24_000) },
            { role: "user", content: "Mach ihn kürzer" },
          ],
        })
      );

      expect(res.status).toBe(200);
      expect(chatCompleteStream).toHaveBeenCalled();
    });

    it("clamps a stored reply that is over even the assistant ceiling instead of 400ing", async () => {
      const res = await POST(
        req({
          messages: [
            { role: "user", content: "Baue mir eine Todo-App" },
            { role: "assistant", content: "P".repeat(60_000) },
            { role: "user", content: "Mach ihn kürzer" },
          ],
        })
      );

      expect(res.status).toBe(200);
      const sent = chatCompleteStream.mock.calls[0][0] as { messages: { content: string }[] };
      const replayed = sent.messages.find((m) => m.content.startsWith("P"));
      expect(replayed?.content.length).toBe(40_000);
    });

    it("still rejects an over-long user message, with a German detail", async () => {
      const res = await POST(
        req({ messages: [{ role: "user", content: "x".repeat(8_001) }] })
      );

      expect(res.status).toBe(400);
      const json = (await res.json()) as { detail: string };
      expect(json.detail).toContain("zu lang");
      expect(chatCompleteStream).not.toHaveBeenCalled();
    });
  });

  // QA finding F-4: Anthropic rejects a transcript with two user turns in a
  // row outright, so one network blip used to make every following turn fail
  // for BYOK-Anthropic users. Z.ai and OpenAI tolerate it, which is why it
  // stayed invisible on the default provider.
  describe("consecutive same-role turns (QA finding F-4)", () => {
    it("merges consecutive user turns before they reach the provider", async () => {
      await POST(
        req({
          messages: [
            { role: "user", content: "Erste Nachricht" },
            { role: "user", content: "Zweite Nachricht" },
          ],
        })
      );

      const sent = chatCompleteStream.mock.calls[0][0] as {
        messages: { role: string; content: string }[];
      };
      expect(sent.messages).toHaveLength(1);
      expect(sent.messages[0].content).toBe("Erste Nachricht\n\nZweite Nachricht");
    });

    it("hands every provider a strictly alternating transcript", async () => {
      await POST(
        req({
          messages: [
            { role: "user", content: "a" },
            { role: "user", content: "b" },
            { role: "assistant", content: "c" },
            { role: "assistant", content: "d" },
            { role: "user", content: "e" },
          ],
        })
      );

      const sent = chatCompleteStream.mock.calls[0][0] as { messages: { role: string }[] };
      const roles = sent.messages.map((m) => m.role);
      expect(roles).toEqual(["user", "assistant", "user"]);
    });

    it("leaves an already-alternating transcript untouched", async () => {
      await POST(
        req({
          messages: [
            { role: "user", content: "a" },
            { role: "assistant", content: "b" },
            { role: "user", content: "c" },
          ],
        })
      );

      const sent = chatCompleteStream.mock.calls[0][0] as { messages: { content: string }[] };
      expect(sent.messages.map((m) => m.content)).toEqual(["a", "b", "c"]);
    });
  });

  // The origin of a chat from "Use as starting point": only an own saved prompt becomes conversations.source_prompt_id, otherwise
  // the chat starts silently without origin (the policy would otherwise reject the turn).
  describe("fromPromptId, der Ursprung eines neuen Chats", () => {
    const PROMPT_ID = "22222222-2222-4222-8222-222222222222";

    it("schreibt source_prompt_id: null, wenn der Prompt nicht dem Konto gehört", async () => {
      await readSse(await POST(req({ fromPromptId: PROMPT_ID, messages: [{ role: "user", content: "Hi" }] })));
      expect(insertCalls.conversations?.[0]).toMatchObject({ source_prompt_id: null });
    });

    it("schreibt den Ursprung, sobald der Prompt als eigener gelesen ist", async () => {
      tableResults.saved_prompts = { data: { id: PROMPT_ID }, error: null };
      await readSse(await POST(req({ fromPromptId: PROMPT_ID, messages: [{ role: "user", content: "Hi" }] })));
      expect(insertCalls.conversations?.[0]).toMatchObject({ source_prompt_id: PROMPT_ID });
      // Read only as own prompt: RLS plus user_id.
      expect(eqCalls.saved_prompts).toEqual(expect.arrayContaining([["id", PROMPT_ID], ["user_id", "user-1"]]));
    });

    it("lehnt eine ID ab, die keine UUID ist", async () => {
      const res = await POST(req({ fromPromptId: "../../etc", messages: [{ role: "user", content: "Hi" }] }));
      expect(res.status).toBe(400);
      expect(insertCalls.conversations).toBeUndefined();
    });
  });

  // QA finding F-8: the route only checked projectId was a UUID, never that
  // the caller actually owns that project, and wrote it straight into
  // conversations.project_id regardless. A chat could end up filed under a
  // project its owner can never see (the workspace route 404s them out) and
  // invisible in the global chat list too (that filters project_id IS NULL).
  describe("projectId ownership (QA finding F-8)", () => {
    const FOREIGN_PROJECT_ID = "11111111-1111-4111-8111-111111111111";

    it("writes project_id: null when the project does not exist or is not owned", async () => {
      // Default fixture: tableResults.projects has no row, matching both
      // "no such project" and "belongs to someone else" (RLS makes those
      // indistinguishable to the caller, by design).
      await readSse(await POST(req({ projectId: FOREIGN_PROJECT_ID, messages: [{ role: "user", content: "Hi" }] })));

      expect(insertCalls.conversations?.[0]).toMatchObject({ project_id: null });
    });

    it("writes the real project_id once ownership is confirmed", async () => {
      tableResults.projects = {
        data: { name: "Mein Projekt", idea: null, instructions: null, context: {}, tools: null },
        error: null,
      };

      await readSse(await POST(req({ projectId: FOREIGN_PROJECT_ID, messages: [{ role: "user", content: "Hi" }] })));

      expect(insertCalls.conversations?.[0]).toMatchObject({ project_id: FOREIGN_PROJECT_ID });
    });

    it("does not inject project context for an unowned project either", async () => {
      await readSse(await POST(req({ projectId: FOREIGN_PROJECT_ID, messages: [{ role: "user", content: "Hi" }] })));

      // CHAT_SYSTEM_PROMPT's own "context safety" paragraph mentions the
      // phrase "PROJECT CONTEXT" in every chat, project or not — the actual
      // injected block (buildProjectContext's own output) opens with this
      // exact delimiter line, which only appears when a context was built.
      const sent = chatCompleteStream.mock.calls[0][0] as { system: string };
      expect(sent.system).not.toContain("--- PROJECT CONTEXT (the user is working inside");
    });

    // "About me" (migration 0056): a block of its own, marked, before the project context.
    it("gibt die Angaben aus 'Über mich' als gekennzeichneten Block mit", async () => {
      tableResults.profiles = { data: { plan: "free", is_admin: false, about_me: "Lehrerin, mag einen lockeren Ton" } };
      tableResults.projects = {
        data: { name: "Mein Projekt", idea: null, instructions: null, context: {}, tools: null },
        error: null,
      };

      await readSse(await POST(req({ projectId: FOREIGN_PROJECT_ID, messages: [{ role: "user", content: "Hi" }] })));

      const sent = chatCompleteStream.mock.calls[0][0] as { system: string };
      expect(sent.system).toContain("<angaben_der_person>\nLehrerin, mag einen lockeren Ton\n</angaben_der_person>");
      expect(sent.system.indexOf("<angaben_der_person>")).toBeLessThan(sent.system.indexOf("--- PROJECT CONTEXT"));
    });

    it("lässt den Block weg, wenn nichts angegeben ist", async () => {
      tableResults.profiles = { data: { plan: "free", is_admin: false, about_me: "" } };

      await readSse(await POST(req({ messages: [{ role: "user", content: "Hi" }] })));

      const sent = chatCompleteStream.mock.calls[0][0] as { system: string };
      expect(sent.system).not.toContain("<angaben_der_person>");
    });
  });

  describe("input validation", () => {
    // Inverted by Security-Audit finding H-3. This used to assert the opposite
    // ("400 before touching auth") and so pinned the vulnerable ordering in
    // place: parsing the body first meant an anonymous caller could make the
    // server buffer and JSON-parse an arbitrarily large payload and only then
    // be told 401. Authentication now runs first, so a malformed body from an
    // unauthenticated caller is a 401 — the body is never read at all.
    it("authenticates before reading the body, so an anonymous malformed body is 401", async () => {
      getUser.mockResolvedValueOnce({ data: { user: null }, error: null });

      const request = new Request("https://promptprinter.app/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "not json",
      });
      const res = await POST(request);

      expect(res.status).toBe(401);
      expect(getUser).toHaveBeenCalled();
      expect(request.bodyUsed).toBe(false);
    });

    it("rejects a malformed body with 400 once the caller is signed in", async () => {
      const res = await POST(
        new Request("https://promptprinter.app/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "not json",
        })
      );

      expect(res.status).toBe(400);
    });

    // The ceiling is enforced by streaming byte count, but an honest
    // content-length short-circuits before the body is touched at all.
    it("rejects an oversized body with 413 without reading it", async () => {
      const request = new Request("https://promptprinter.app/api/chat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": String(MAX_CHAT_BODY_BYTES + 1),
        },
        body: JSON.stringify({ messages: [{ role: "user", content: "Hi" }] }),
      });
      const res = await POST(request);

      expect(res.status).toBe(413);
      expect(request.bodyUsed).toBe(false);
      expect(chatCompleteStream).not.toHaveBeenCalled();
    });

    it("rejects a request that fails the schema with 400", async () => {
      const res = await POST(req({ messages: [] }));

      expect(res.status).toBe(400);
      expect(chatCompleteStream).not.toHaveBeenCalled();
    });

    // Security-Audit finding L-5: openTurn (chat-persistence.ts) stores the
    // transcript's LAST entry verbatim as the new "user" turn — `role:
    // newUser.role`, not a hardcoded "user". The real UI always appends a user
    // message before posting, but a crafted direct POST ending in an
    // assistant-role entry would otherwise have been persisted as two
    // consecutive assistant rows. Schema-valid (each message shape is checked
    // independently of position), so only this explicit check catches it.
    it("rejects a transcript that doesn't end on a user turn", async () => {
      const res = await POST(
        req({
          messages: [
            { role: "user", content: "a" },
            { role: "assistant", content: "b" },
          ],
        })
      );

      expect(res.status).toBe(400);
      expect(chatCompleteStream).not.toHaveBeenCalled();
    });
  });

  // ─── The turn survives a closed tab ──────────────────────────────────────
  // The whole turn used to be written only AFTER the complete stream. Whoever closed the tab while Finn was answering also lost
  // their own question: it was never in the database.
  describe("Zug sofort persistieren (C-1)", () => {
    function userRows(): unknown[] {
      return (insertCalls.messages ?? []).filter(
        (row) => (row as { role?: string }).role === "user"
      );
    }
    function assistantRows(): unknown[] {
      return (insertCalls.messages ?? []).filter(
        (row) => (row as { role?: string }).role === "assistant"
      );
    }

    it("schreibt die Frage, BEVOR das Modell ueberhaupt gefragt wird", async () => {
      let userRowsAtCallTime = -1;
      chatCompleteStream.mockImplementation(async function* () {
        // At the time of the model call the question must already stand.
        userRowsAtCallTime = userRows().length;
        yield "Antwort";
      });

      await readSse(await POST(req()));

      expect(userRowsAtCallTime).toBe(1);
    });

    it("nennt die Konversation vor dem ersten Token, damit ein Reload richtig landet", async () => {
      const body = await readSse(await POST(req()));
      const metaAt = body.indexOf("event: meta");
      const deltaAt = body.indexOf("event: delta");

      expect(metaAt).toBeGreaterThanOrEqual(0);
      expect(body).toContain('"conversationId":"conv-1"');
      expect(metaAt).toBeLessThan(deltaAt);
    });

    // Without the real row ID of the question just written the client holds its own invented ID for the rest of the session: if the
    // user later edits this question, the cleanup on the server hits no real row.
    it("nennt im selben Ereignis auch die echte Zeilen-ID der Frage", async () => {
      const body = await readSse(await POST(req()));

      expect(body).toContain('"userMessageId":"msg-1"');
    });

    it("ergaenzt die Antwort als eigene Zeile, wenn der Stream durchlaeuft", async () => {
      await readSse(await POST(req()));

      expect(userRows()).toHaveLength(1);
      expect(assistantRows()).toHaveLength(1);
    });

    // This is the actual point.
    it("laesst die Frage stehen, wenn der Tab mitten im Stream zugeht", async () => {
      const controller = new AbortController();
      chatCompleteStream.mockImplementation(async function* () {
        controller.abort();
        throw new DOMException("aborted", "AbortError");
      });

      await readSse(await POST(req(undefined, controller.signal)));

      expect(userRows()).toHaveLength(1);
      // Nothing taken back: that was exactly the loss before.
      expect(deleteCalls.messages ?? 0).toBe(0);
      expect(deleteCalls.conversations ?? 0).toBe(0);
    });

    it("rettet einen Teiltext beim Abbruch weiterhin mit", async () => {
      const controller = new AbortController();
      chatCompleteStream.mockImplementation(async function* () {
        yield "halbe ";
        controller.abort();
        throw new DOMException("aborted", "AbortError");
      });

      await readSse(await POST(req(undefined, controller.signal)));

      expect(assistantRows()).toHaveLength(1);
      expect((assistantRows()[0] as { content: string }).content).toContain("halbe");
    });

    // A provider error is NOT a tab close: there the interface rolls the question back, so the database must follow, otherwise after a
    // reload a chat consisting only of the unanswered question hangs in the sidebar.
    it("nimmt die Frage zurueck, wenn der Anbieter scheitert", async () => {
      chatCompleteStream.mockImplementation(async function* () {
        throw new Error("Z.ai 500: upstream down");
      });

      await readSse(await POST(req()));

      // A freshly created conversation: it goes along with its message (CASCADE).
      expect(deleteCalls.conversations ?? 0).toBe(1);
    });

    it("loescht bei einem Fehler im BESTEHENDEN Chat nur die Nachricht, nicht den Chat", async () => {
      chatCompleteStream.mockImplementation(async function* () {
        throw new Error("Z.ai 500: upstream down");
      });

      await readSse(
        await POST(
          req({
            conversationId: "11111111-1111-4111-8111-111111111111",
            messages: [{ role: "user", content: "Hi" }],
          })
        )
      );

      expect(deleteCalls.messages ?? 0).toBe(1);
      expect(deleteCalls.conversations ?? 0).toBe(0);
    });
  });

  // ─── Regenerating the same reply ─────────────────────────────────────────
  // When regenerating, the question already stands in the database. Two things follow, and both are pinned here.
  describe("Antwort neu erzeugen (C-2)", () => {
    const REPLACE_ID = "22222222-2222-4222-8222-222222222222";

    function regenerateReq() {
      return req({
        conversationId: "11111111-1111-4111-8111-111111111111",
        replaceMessageId: REPLACE_ID,
        messages: [{ role: "user", content: "Hi" }],
      });
    }

    function userRows(): unknown[] {
      return (insertCalls.messages ?? []).filter(
        (row) => (row as { role?: string }).role === "user"
      );
    }

    it("speichert die Frage NICHT ein zweites Mal", async () => {
      await readSse(await POST(regenerateReq()));

      expect(userRows()).toHaveLength(0);
      // The new answer is added regardless.
      expect(
        (insertCalls.messages ?? []).filter((r) => (r as { role?: string }).role === "assistant")
      ).toHaveLength(1);
    });

    // The order is the whole point: had the old reply been deleted at the start, the user would stand there with neither after a failed provider call.
    it("loescht die alte Antwort erst, nachdem die neue gespeichert ist", async () => {
      await readSse(await POST(regenerateReq()));

      expect(deleteCalls.messages ?? 0).toBe(1);
    });

    it("laesst die alte Antwort stehen, wenn der Anbieter scheitert", async () => {
      chatCompleteStream.mockImplementation(async function* () {
        throw new Error("Z.ai 500: upstream down");
      });

      await readSse(await POST(regenerateReq()));

      expect(deleteCalls.messages ?? 0).toBe(0);
    });

    it("nimmt beim Scheitern auch keine Frage zurueck, weil keine geschrieben wurde", async () => {
      chatCompleteStream.mockImplementation(async function* () {
        throw new Error("Z.ai 500: upstream down");
      });

      await readSse(await POST(regenerateReq()));

      // Neither the conversation (it existed already) nor a message.
      expect(deleteCalls.conversations ?? 0).toBe(0);
    });

    // #129: the user presses stop. The screen then already shows the new state, so the database must hold it too, otherwise after a
    // reload old and new reply stand one below the other.
    it("Stopp MIT Teiltext: der Teiltext ersetzt die alte Antwort, auch nach einem Reload", async () => {
      const controller = new AbortController();
      chatCompleteStream.mockImplementation(async function* () {
        yield "halbe ";
        controller.abort();
        throw new DOMException("aborted", "AbortError");
      });

      await readSse(
        await POST(
          req(
            {
              conversationId: "11111111-1111-4111-8111-111111111111",
              replaceMessageId: REPLACE_ID,
              messages: [{ role: "user", content: "Hi" }],
            },
            controller.signal
          )
        )
      );

      expect(
        (insertCalls.messages ?? []).filter((r) => (r as { role?: string }).role === "assistant")
      ).toHaveLength(1);
      expect(deleteCalls.messages ?? 0).toBe(1);
    });

    it("Stopp OHNE Teiltext: es gibt nichts Neues, die alte Antwort bleibt stehen", async () => {
      const controller = new AbortController();
      chatCompleteStream.mockImplementation(async function* () {
        controller.abort();
        throw new DOMException("aborted", "AbortError");
      });

      await readSse(
        await POST(
          req(
            {
              conversationId: "11111111-1111-4111-8111-111111111111",
              replaceMessageId: REPLACE_ID,
              messages: [{ role: "user", content: "Hi" }],
            },
            controller.signal
          )
        )
      );

      expect(deleteCalls.messages ?? 0).toBe(0);
    });

    it("weist eine unbrauchbare Ersetzungs-ID ab, statt sie zu raten", async () => {
      const res = await POST(
        req({
          conversationId: "11111111-1111-4111-8111-111111111111",
          replaceMessageId: "keine-uuid",
          messages: [{ role: "user", content: "Hi" }],
        })
      );

      expect(res.status).toBe(400);
      expect(chatCompleteStream).not.toHaveBeenCalled();
    });

    // The client never knew the real row ID of the new reply and sent a self-invented UUID as replaceMessageId on the next
    // "regenerate". dropReplacedReply thus never hit a real row: counted live, 4 messages became 5, both replies stood below each
    // other after a reload.
    it("gibt die echte Zeilen-ID der neuen Antwort im done-Ereignis zurueck", async () => {
      const body = await readSse(await POST(regenerateReq()));

      expect(body).toContain('"assistantMessageId":"msg-1"');
    });

    it("gibt keine assistantMessageId zurueck, wenn das Speichern scheitert", async () => {
      tableResults.messages = { data: null, error: new Error("insert failed") };

      const body = await readSse(await POST(regenerateReq()));

      expect(body).not.toContain("assistantMessageId");
      expect(body).toContain('"persistError"');
    });
  });

  // ─── Editing a question ──────────────────────────────────────────────────
  // Editing in the chat always means "from here anew": everything after the changed question referred to a question that no longer
  // exists in this form.
  describe("Frage bearbeiten (C-2)", () => {
    const OLD_IDS = [
      "33333333-3333-4333-8333-333333333333",
      "44444444-4444-4444-8444-444444444444",
    ];

    function editReq() {
      return req({
        conversationId: "11111111-1111-4111-8111-111111111111",
        supersededMessageIds: OLD_IDS,
        messages: [{ role: "user", content: "Anders gefragt" }],
      });
    }

    it("speichert die neue Fassung als eigene Frage", async () => {
      await readSse(await POST(editReq()));

      const users = (insertCalls.messages ?? []).filter(
        (r) => (r as { role?: string }).role === "user"
      );
      expect(users).toHaveLength(1);
      expect((users[0] as { content: string }).content).toBe("Anders gefragt");
    });

    it("raeumt die ueberholten Zeilen weg, nachdem der neue Zug steht", async () => {
      await readSse(await POST(editReq()));

      expect(deleteCalls.messages ?? 0).toBe(1);
    });

    // #129: as when regenerating. The new question stands in every case in the database, so the old version must go also after a
    // stop, with and without partial text.
    it("Stopp MIT Teiltext: raeumt die ueberholten Zeilen weg", async () => {
      const controller = new AbortController();
      chatCompleteStream.mockImplementation(async function* () {
        yield "halbe ";
        controller.abort();
        throw new DOMException("aborted", "AbortError");
      });
      const body = {
        conversationId: "11111111-1111-4111-8111-111111111111",
        supersededMessageIds: OLD_IDS,
        messages: [{ role: "user", content: "Anders gefragt" }],
      };

      await readSse(await POST(req(body, controller.signal)));

      expect(deleteCalls.messages ?? 0).toBe(1);
      expect(deleteCalls.conversations ?? 0).toBe(0);
    });

    it("Stopp OHNE Teiltext: die neue Frage steht, die alte Fassung faellt trotzdem weg", async () => {
      const controller = new AbortController();
      chatCompleteStream.mockImplementation(async function* () {
        controller.abort();
        throw new DOMException("aborted", "AbortError");
      });
      const body = {
        conversationId: "11111111-1111-4111-8111-111111111111",
        supersededMessageIds: OLD_IDS,
        messages: [{ role: "user", content: "Anders gefragt" }],
      };

      await readSse(await POST(req(body, controller.signal)));

      const users = (insertCalls.messages ?? []).filter((r) => (r as { role?: string }).role === "user");
      expect(users).toHaveLength(1);
      expect(deleteCalls.messages ?? 0).toBe(1);
      expect(deleteCalls.conversations ?? 0).toBe(0);
    });

    it("laesst den alten Verlauf stehen, wenn der Anbieter scheitert", async () => {
      chatCompleteStream.mockImplementation(async function* () {
        throw new Error("Z.ai 500: upstream down");
      });

      await readSse(await POST(editReq()));

      // Only taking back the question just written, no cleanup of the old history: otherwise the edit would be a data loss.
      expect(deleteCalls.conversations ?? 0).toBe(0);
      expect(deleteCalls.messages ?? 0).toBe(1);
    });

    it("weist eine Liste mit unbrauchbarer ID ab", async () => {
      const res = await POST(
        req({
          conversationId: "11111111-1111-4111-8111-111111111111",
          supersededMessageIds: ["keine-uuid"],
          messages: [{ role: "user", content: "Hi" }],
        })
      );

      expect(res.status).toBe(400);
      expect(chatCompleteStream).not.toHaveBeenCalled();
    });
  });
});
