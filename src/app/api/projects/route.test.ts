import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

// The expected texts are the German ones: every request carries the cookie pp-locale=de, without it the API answers in English.

// QA finding C-6. This route enforces the plan's project cap and the admin
// exemption — both things that quietly stop working if nobody checks them.

const getUser = vi.fn();
const rateLimit = vi.fn();
const insert = vi.fn();

const tableResults: Record<string, { data?: unknown; error?: unknown; count?: number }> = {};

function builder(table: string) {
  const result = () => tableResults[table] ?? { data: null, error: null, count: 0 };
  const chain: Record<string, unknown> = {
    maybeSingle: async () => result(),
    single: async () => (table === "projects" ? insert() : result()),
    then: (resolve: (v: unknown) => unknown) => resolve(result()),
  };
  for (const m of ["select", "eq", "insert", "order", "limit"]) chain[m] = () => chain;
  return chain;
}

vi.mock("@/server/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser }, from: (t: string) => builder(t) }),
}));
vi.mock("@/server/security/rate-limit", () => ({
  rateLimit: (...a: unknown[]) => rateLimit(...a),
  rateLimitKey: () => "u:user-1",
}));

function req(body: unknown = { name: "Mein Projekt" }) {
  return new Request("https://promptprinter.app/api/projects", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "pp-locale=de" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/projects", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    rateLimit.mockResolvedValue({ allowed: true, remaining: 29, resetAt: Date.now() + 1000 });
    insert.mockResolvedValue({ data: { id: "proj-1" }, error: null });
    tableResults.profiles = { data: { plan: "free", is_admin: false } };
    tableResults.projects = { data: null, error: null, count: 0 };
  });

  it("creates a project and returns its id", async () => {
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ projectId: "proj-1" });
  });

  it("requires authentication", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    const res = await POST(req());
    expect(res.status).toBe(401);
  });

  it("rejects a malformed body", async () => {
    const res = await POST(req("not json"));
    expect(res.status).toBe(400);
  });

  it("rejects a name that is too short to be a name", async () => {
    const res = await POST(req({ name: "a" }));
    expect(res.status).toBe(400);
  });

  describe("plan limits", () => {
    it("blocks a free account at its project cap", async () => {
      tableResults.projects = { data: null, error: null, count: 3 };
      const res = await POST(req());
      expect(res.status).toBe(403);
      expect((await res.json()).kind).toBe("projects");
    });

    // A row with plan = 'pro' stays in the database and is Free (shared/lib/plans.ts).
    it("holds an old account with plan = 'pro' to the same cap", async () => {
      tableResults.profiles = { data: { plan: "pro", is_admin: false } };
      tableResults.projects = { data: null, error: null, count: 3 };
      const res = await POST(req());
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ kind: "projects", limit: 3, plan: "free" });
    });

    it("exempts an admin from the cap and the hourly limit alike", async () => {
      tableResults.profiles = { data: { plan: "free", is_admin: true } };
      tableResults.projects = { data: null, error: null, count: 99 };
      rateLimit.mockResolvedValue({ allowed: false, remaining: 0, resetAt: Date.now() + 1000 });

      const res = await POST(req());

      expect(res.status).toBe(200);
      expect(rateLimit).not.toHaveBeenCalled();
    });

    // #202: a read error doesn't loosen the limit (a count of 0 would mean "under the limit").
    it("antwortet 503 und legt nichts an, wenn die Zählung nicht gelesen werden kann", async () => {
      tableResults.projects = { data: null, error: { message: "connection reset" }, count: 0 };
      const res = await POST(req());
      expect(res.status).toBe(503);
    });

    it("antwortet 503, wenn das Profil nicht gelesen werden kann", async () => {
      tableResults.profiles = { data: null, error: { message: "connection reset" } };
      const res = await POST(req());
      expect(res.status).toBe(503);
    });

    it("treats an unknown plan value as free rather than as unlimited", async () => {
      tableResults.profiles = { data: { plan: "enterprise", is_admin: false } };
      tableResults.projects = { data: null, error: null, count: 3 };
      const res = await POST(req());
      expect(res.status).toBe(403);
    });
  });

  it("rejects once the hourly rate limit is exceeded", async () => {
    rateLimit.mockResolvedValue({ allowed: false, remaining: 0, resetAt: Date.now() + 60_000 });
    const res = await POST(req());
    expect(res.status).toBe(429);
  });

  it("reports a failed insert rather than pretending it worked", async () => {
    insert.mockResolvedValue({ data: null, error: { message: "db down" } });
    const res = await POST(req());
    expect(res.status).toBe(500);
  });

  // Security-Audit finding M-1: the detail used to interpolate error.message,
  // handing a caller the database's own vocabulary (constraints, columns,
  // policy names).
  it("never surfaces the database's own error text", async () => {
    insert.mockResolvedValue({
      data: null,
      error: { message: 'new row violates row-level security policy for table "projects"' },
    });
    const res = await POST(req());
    const body = (await res.json()) as { detail: string };

    expect(res.status).toBe(500);
    expect(body.detail).not.toContain("row-level security");
    expect(body.detail).not.toContain("projects");
    expect(body.detail).toBe("Projekt konnte nicht angelegt werden. Bitte versuch es erneut.");
  });
});
