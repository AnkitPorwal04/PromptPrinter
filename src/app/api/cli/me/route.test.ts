import { beforeEach, describe, expect, it, vi } from "vitest";

const getUser = vi.fn();
const tables: Record<string, { data: unknown; error: unknown }> = {};
const eq = vi.fn();
const createClientForRequest = vi.fn();
vi.mock("@/server/supabase/server", () => ({
  createClientForRequest: (...a: unknown[]) => createClientForRequest(...a),
}));

const checkCliSession = vi.fn();
vi.mock("@/server/cli-login/sessions", () => ({ checkCliSession: (...a: unknown[]) => checkCliSession(...a) }));

const llmConfig = vi.fn();
const selfHostedEndpointActive = vi.fn();
vi.mock("@/server/llm", () => ({
  llmConfig: () => llmConfig(),
  selfHostedEndpointActive: () => selfHostedEndpointActive(),
}));

const rateLimit = vi.fn();
vi.mock("@/server/security/rate-limit", () => ({
  rateLimit: (...a: unknown[]) => rateLimit(...a),
  rateLimitKey: () => "key",
}));

const freePromptsLeft = vi.fn();
vi.mock("@/server/free-trial", () => ({ freePromptsLeft: (...a: unknown[]) => freePromptsLeft(...a) }));

import { ZAI_CONSENT_VERSION } from "@/server/consent";
import { GET } from "./route";

function client() {
  return {
    auth: { getUser },
    from: (table: string) => {
      const result = tables[table];
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => {
          eq(table, column, value);
          return chain;
        },
        limit: () => Promise.resolve(result),
        maybeSingle: () => Promise.resolve(result),
      };
      return chain;
    },
  };
}

function get(authorization?: string) {
  return new Request("https://promptprinter.app/api/cli/me", {
    headers: { "x-forwarded-for": "192.0.2.60", ...(authorization ? { authorization } : {}) },
  });
}

const CONSENT = { zai_consent: { version: ZAI_CONSENT_VERSION, at: "2026-11-02T00:00:00Z" } };

function signedIn(appMetadata: unknown = {}) {
  getUser.mockResolvedValue({ data: { user: { id: "u1", email: "du@beispiel.ch", app_metadata: appMetadata } } });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  // The environment's server keys count for the fallback check (server/llm-failover.ts), every test sets them itself.
  vi.stubEnv("ZAI_API_KEY", "");
  vi.stubEnv("GEMINI_API_KEY", "");
  rateLimit.mockResolvedValue({ allowed: true, resetAt: Date.now() + 1000 });
  createClientForRequest.mockResolvedValue(client());
  checkCliSession.mockResolvedValue("ok");
  llmConfig.mockReturnValue({ provider: "zai" });
  selfHostedEndpointActive.mockReturnValue(false);
  tables.profiles = { data: { plan: "free", is_admin: false }, error: null };
  tables.user_api_keys = { data: [], error: null };
  freePromptsLeft.mockResolvedValue(0);
  signedIn();
});

describe("GET /api/cli/me", () => {
  it("Free ohne Key im Gratis-Rahmen: kein Key nötig, aber die Zustimmung, und die Zahl der Gratis-Prompts", async () => {
    freePromptsLeft.mockResolvedValue(2);
    expect(await (await GET(get("Bearer tok"))).json()).toMatchObject({
      needsOwnKey: false,
      freePromptsLeft: 2,
      needsConsent: true,
    });
  });

  it("Free ohne Key und ohne Gratis-Prompts: der Key fehlt, die Zustimmung spielt noch keine Rolle", async () => {
    const res = await GET(get("Bearer tok"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      email: "du@beispiel.ch",
      plan: "free",
      hasOwnKey: false,
      needsOwnKey: true,
      freePromptsLeft: 0,
      needsConsent: false,
      serverModel: "zai",
    });
  });

  it("Free mit Key: alles da, der eigene Key geht nie an Z.ai und braucht keine Zustimmung", async () => {
    tables.user_api_keys = { data: [{ provider: "gemini" }], error: null };
    expect(await (await GET(get("Bearer tok"))).json()).toMatchObject({
      hasOwnKey: true,
      needsOwnKey: false,
      needsConsent: false,
    });
  });

  it("ein Admin ohne Key auf Z.ai braucht die Zustimmung, mit ihr nicht mehr", async () => {
    tables.profiles = { data: { plan: "free", is_admin: true }, error: null };
    expect(await (await GET(get("Bearer tok"))).json()).toEqual({
      email: "du@beispiel.ch",
      plan: "free",
      hasOwnKey: false,
      needsOwnKey: false,
      needsConsent: true,
      serverModel: "zai",
    });
    expect(freePromptsLeft).not.toHaveBeenCalled();
    signedIn(CONSENT);
    expect((await (await GET(get("Bearer tok"))).json()).needsConsent).toBe(false);
  });

  it("ein Admin auf einem anderen Anbieter als Z.ai braucht keine Zustimmung", async () => {
    tables.profiles = { data: { plan: "free", is_admin: true }, error: null };
    llmConfig.mockReturnValue({ provider: "gemini" });
    expect((await (await GET(get("Bearer tok"))).json()).needsConsent).toBe(false);
  });

  // A row with plan = 'pro' stays in the database and is Free (shared/lib/plans.ts): the answer says "free", and without a key the free allowance applies.
  it("ein altes Konto mit plan = 'pro' ist Free: Gratis-Rahmen, danach der eigene Key", async () => {
    tables.profiles = { data: { plan: "pro", is_admin: false }, error: null };
    freePromptsLeft.mockResolvedValue(3);
    expect(await (await GET(get("Bearer tok"))).json()).toMatchObject({
      plan: "free",
      needsOwnKey: false,
      freePromptsLeft: 3,
    });
    freePromptsLeft.mockResolvedValue(0);
    expect(await (await GET(get("Bearer tok"))).json()).toMatchObject({
      plan: "free",
      needsOwnKey: true,
      freePromptsLeft: 0,
    });
  });

  it("Einzelbetrieb auf dem Endpunkt des Betreibers: Free ohne Key braucht weder Key noch Gratis-Rahmen noch Zustimmung", async () => {
    selfHostedEndpointActive.mockReturnValue(true);
    llmConfig.mockReturnValue({ provider: "endpoint", model: "qwen3" });
    expect(await (await GET(get("Bearer tok"))).json()).toEqual({
      email: "du@beispiel.ch",
      plan: "free",
      hasOwnKey: false,
      needsOwnKey: false,
      needsConsent: false,
    });
    expect(freePromptsLeft).not.toHaveBeenCalled();
  });

  it("ein Admin auf Free braucht keinen eigenen Key", async () => {
    tables.profiles = { data: { plan: "free", is_admin: true }, error: null };
    expect((await (await GET(get("Bearer tok"))).json()).needsOwnKey).toBe(false);
  });

  // The recipient that the terminal app names before `/pp --kontext` (cli/src/repl.mjs): only an identifier, and only if the server
  // way really goes to Z.ai alone. Otherwise the field is missing, and the terminal names it neutrally.
  it("nennt Z.ai als Empfänger des Server-Wegs nur, wenn der Text dorthin und nirgends sonst geht", async () => {
    expect((await (await GET(get("Bearer tok"))).json()).serverModel).toBe("zai");

    for (const config of [{ provider: "gemini" }, { provider: "endpoint", model: "qwen3" }, null]) {
      llmConfig.mockReturnValue(config);
      expect(await (await GET(get("Bearer tok"))).json(), JSON.stringify(config)).not.toHaveProperty("serverModel");
    }
  });

  it("mit Ausweich-Anbieter nennt die Antwort keinen Empfänger: derselbe Text könnte an Google gehen", async () => {
    vi.stubEnv("ZAI_API_KEY", "z-geheim");
    vi.stubEnv("GEMINI_API_KEY", "g-geheim");
    expect(await (await GET(get("Bearer tok"))).json()).not.toHaveProperty("serverModel");
  });

  it("verrät vom Server weder Adresse noch Modell noch Key", async () => {
    vi.stubEnv("LLM_BASE_URL", "http://ollama.intern:11434/v1");
    llmConfig.mockReturnValue({ provider: "endpoint", model: "qwen3-intern" });
    const own = await (await GET(get("Bearer tok"))).text();
    vi.stubEnv("ZAI_API_KEY", "z-geheim");
    llmConfig.mockReturnValue({ provider: "zai", model: "glm-intern" });
    const zai = await (await GET(get("Bearer tok"))).text();
    for (const secret of ["intern", "11434", "geheim", "glm", "qwen"]) {
      expect(own + zai, secret).not.toContain(secret);
    }
  });

  it("fragt beide Tabellen ausdrücklich nach dem eigenen Konto (zweite Linie neben RLS)", async () => {
    await GET(get("Bearer tok"));
    expect(eq).toHaveBeenCalledWith("profiles", "id", "u1");
    expect(eq).toHaveBeenCalledWith("user_api_keys", "user_id", "u1");
  });

  it("verrät den Key nicht: die Antwort nennt keinen Anbieter und keinen Schlüssel", async () => {
    tables.user_api_keys = { data: [{ provider: "anthropic", encrypted_key: "geheim" }], error: null };
    const text = await (await GET(get("Bearer tok"))).text();
    expect(text).not.toContain("anthropic");
    expect(text).not.toContain("geheim");
  });

  it("ohne Bearer-Kopf oder mit fremdem Schema 401, auch mit Cookie, ohne den Auth-Server zu fragen", async () => {
    for (const header of [undefined, "Basic abc"]) {
      const res = await GET(get(header));
      expect(res.status, String(header)).toBe(401);
      expect((await res.json()).kind).toBe("unauthorized");
    }
    expect(createClientForRequest).not.toHaveBeenCalled();
    expect(getUser).not.toHaveBeenCalled();
  });

  it("ein ungültiges Token oder ein gelöschtes Konto ergibt 401", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    const res = await GET(get("Bearer tot"));
    expect(res.status).toBe(401);
    expect((await res.json()).kind).toBe("unauthorized");
  });

  it("nur ein eingetragenes Terminal: ein Browser-Token oder eine zu alte Sitzung ergibt 401, ein Ausfall 503", async () => {
    for (const verdict of ["unknown", "expired"]) {
      checkCliSession.mockResolvedValue(verdict);
      const res = await GET(get("Bearer tok"));
      expect(res.status, verdict).toBe(401);
      expect((await res.json()).kind).toBe("unauthorized");
    }
    expect(checkCliSession).toHaveBeenCalledWith("tok");
    checkCliSession.mockRejectedValue(new Error("kaputt"));
    expect((await GET(get("Bearer tok"))).status).toBe(503);
  });

  it("ein Lesefehler ist nicht 'Free ohne Key', sondern 503", async () => {
    tables.profiles = { data: null, error: { message: "kaputt" } };
    const res = await GET(get("Bearer tok"));
    expect(res.status).toBe(503);
    expect((await res.json()).kind).toBe("unavailable");
  });

  it("das Ratenlimit greift vor dem Auth-Server und nennt die Wartezeit", async () => {
    rateLimit.mockResolvedValue({ allowed: false, resetAt: Date.now() + 30_000 });
    const res = await GET(get("Bearer tok"));
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.kind).toBe("rate_limited");
    expect(body.retryAfter).toBeGreaterThan(0);
    expect(getUser).not.toHaveBeenCalled();
  });
});
