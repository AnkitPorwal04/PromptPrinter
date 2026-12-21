import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Contract of the input check: what a caller of POST /api/projects/[id]/brain gets back for every input, status code and the WHOLE
// answer, so a change of the zod version changes no answer silently. The cases stand in route.validation.cases.json (record anew:
// `RECORD_VALIDATION=1 npx vitest run <this file>`, then read the diff). A valid input gets as far as the ownership check and
// ends there with 404 (the project belongs to nobody): so the contract stays limited to the check's boundary, without model call,
// reservation or storage. A case with `id` sets the identifier from the address, otherwise it is a valid UUID.

const CASES_FILE = fileURLToPath(new URL("./route.validation.cases.json", import.meta.url));
type Case = { name: string; id?: string; body: unknown; raw?: string; status?: number; response?: unknown };
const recorded: Case[] = JSON.parse(readFileSync(CASES_FILE, "utf8"));
const PROJECT_ID = "6b0c3c58-2f0e-4d43-9d8a-2a6f2f1d7e10";

const getUser = vi.fn();
const tableResults: Record<string, { data?: unknown; error?: unknown }> = {};

// Like Postgres: the column id is a uuid and rejects any other text with an error.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_REJECTED = { data: null, error: { code: "22P02", message: "invalid input syntax for type uuid" } };

function builder(table: string) {
  let rejected = false;
  const result = () => (rejected ? UUID_REJECTED : (tableResults[table] ?? { data: null, error: null }));
  const chain: Record<string, unknown> = {
    maybeSingle: async () => result(),
    single: async () => result(),
    then: (resolve: (v: unknown) => unknown) => resolve(result()),
  };
  for (const m of ["select", "order", "limit"]) chain[m] = () => chain;
  chain.eq = (column: string, value: unknown) => {
    if (column === "id" && !UUID.test(String(value))) rejected = true;
    return chain;
  };
  return chain;
}

vi.mock("@/server/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser }, from: (t: string) => builder(t) }),
}));
vi.mock("@/server/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => builder("admin") }),
}));
vi.mock("@/server/security/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/security/rate-limit")>();
  return { ...actual, rateLimit: vi.fn(), rateLimitKey: () => "u:user-1", reserveServerKeyCall: vi.fn() };
});
vi.mock("@/server/byok", () => ({ getUserOverride: vi.fn() }));
vi.mock("@/server/llm", () => ({ llmConfig: () => null }));
vi.mock("@/features/projects/lib/brain-sources", () => ({ collectBrainSources: vi.fn() }));
vi.mock("@/server/brain/analyze", async () => {
  const actual = await vi.importActual<typeof import("@/server/brain/analyze")>("@/server/brain/analyze");
  return { ...actual, analyzeProjectBrain: vi.fn() };
});

import { POST } from "./route";

// The expected texts are the German ones: every request carries the cookie pp-locale=de, without it the API answers in English.

const paramsOf = (c: Case) => ({ params: Promise.resolve({ id: c.id ?? PROJECT_ID }) });

function request(c: Case) {
  return new Request(`https://promptprinter.app/api/projects/${c.id ?? PROJECT_ID}/brain`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "pp-locale=de" },
    body: c.raw !== undefined ? c.raw : JSON.stringify(c.body),
  });
}

function reset() {
  vi.clearAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
  tableResults.projects = { data: null, error: null }; // belongs to nobody: 404 after the input check
}
beforeEach(reset);

describe("POST /api/projects/[id]/brain: Antworten auf Eingaben (Vertrag)", () => {
  if (process.env.RECORD_VALIDATION === "1") {
    it("nimmt die Antworten auf", async () => {
      const out: Case[] = [];
      for (const c of recorded) {
        reset();
        const res = await POST(request(c), paramsOf(c));
        out.push({
          name: c.name,
          ...(c.id !== undefined ? { id: c.id } : {}),
          body: c.body,
          ...(c.raw !== undefined ? { raw: c.raw } : {}),
          status: res.status,
          response: await res.json(),
        });
      }
      writeFileSync(CASES_FILE, JSON.stringify(out, null, 2) + "\n");
    });
    return;
  }

  for (const c of recorded) {
    it(c.name, async () => {
      const res = await POST(request(c), paramsOf(c));
      expect(res.status).toBe(c.status);
      expect(await res.json()).toEqual(c.response);
    });
  }

  it("hat Fälle (der Vertrag ist nicht leer)", () => {
    expect(recorded.length).toBeGreaterThanOrEqual(15);
  });
});
