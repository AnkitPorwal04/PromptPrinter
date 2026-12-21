import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { siteUrl } from "@/shared/lib/site-url";

// Every route under api/ stands here: either each of its methods requires AAL2 when a factor is set up, or it has a reason why
// not. A new route without an entry makes the test fail. What is checked is the behaviour: a session with a confirmed factor on
// AAL1 gets 403 before the route touches the database or admin client.

const state = vi.hoisted(() => ({ aal: "aal1", tables: [] as string[] }));

const user = { id: "user-1", email: "a@example.test", app_metadata: {}, factors: [{ id: "f-1", status: "verified" }] };

function fakeClient() {
  const touch = (table: string) => {
    state.tables.push(table);
    throw new Error(`database touched: ${table}`);
  };
  return {
    auth: {
      getUser: async () => ({ data: { user }, error: null }),
      getClaims: async () => ({ data: { claims: { aal: state.aal } } }),
    },
    from: touch,
    rpc: touch,
    storage: { from: touch },
  };
}

vi.mock("@/server/supabase/server", () => ({
  createClient: async () => fakeClient(),
  createClientForRequest: async () => fakeClient(),
}));
vi.mock("@/server/supabase/admin", () => ({ createAdminClient: () => fakeClient() }));
vi.mock("@/server/security/rate-limit", async (original) => ({
  ...(await original<typeof import("@/server/security/rate-limit")>()),
  rateLimit: async () => ({ allowed: true, limit: 1, remaining: 1, resetAt: Date.now() }),
}));
vi.mock("@/server/cli-login/sessions", async (original) => ({
  ...(await original<typeof import("@/server/cli-login/sessions")>()),
  checkCliSession: async () => "ok",
}));

const API = join(process.cwd(), "src", "app", "api");
const UUID = "11111111-1111-4111-8111-111111111111";

/** Route (folder under api/) → method → a request that gets as far as the session check. */
const REQUIRED: Record<string, Record<string, { query?: string; body?: unknown }>> = {
  account: { DELETE: { body: {} } },
  "account/export": { GET: {} },
  chat: { POST: { body: {} } },
  "cli/approve": { POST: { body: { action: "approve", userCode: "BCDF-GHJK" } } },
  "cli/sessions": { GET: {}, DELETE: { query: `?id=${UUID}` } },
  "consent/zai": { POST: {}, DELETE: {} },
  projects: { POST: { body: { name: "Probe" } } },
  "projects/[id]/brain": { POST: { body: {} }, DELETE: {} },
  "projects/[id]/brain/status": { GET: {} },
  "prompts/[id]/share": { GET: {}, POST: {}, DELETE: {} },
  "settings/api-key": { POST: { body: {} }, PATCH: { body: {} }, DELETE: { query: "?provider=openai" } },
  "test-run": { POST: { body: { prompt: "Hallo" } } },
};

const EXEMPT: Record<string, string> = {
  auth: "Anmelden, Registrieren, Reset: ohne Sitzung",
  "auth/mfa": "der Weg, auf dem der Faktor nachgewiesen wird; prüft je Aktion selbst",
  "cli/device": "startet die Geräte-Anmeldung ohne Sitzung",
  "cli/token": "holt die im Browser mit AAL2 freigegebene Sitzung ab",
  "cli/refresh": "verlängert eine Terminal-Sitzung",
  "cli/logout": "beendet die eigene Terminal-Sitzung",
  "cli/me": "nur Bearer: Terminal-Sitzungen sind immer AAL1",
  "cli/prompts": "nur Bearer: Terminal-Sitzungen sind immer AAL1",
  "cli/prompts/[id]": "nur Bearer: Terminal-Sitzungen sind immer AAL1",
  contact: "Kontaktformular, liest keine Kontodaten",
  health: "Betriebsprüfung ohne Sitzung",
};

function routes(dir = API): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return routes(join(dir, entry.name));
    return entry.name === "route.ts" ? [relative(API, dir).replaceAll("\\", "/")] : [];
  });
}

const HTTP_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
type Handler = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;

// Spelled out, because Vite resolves a path from a variable only one level deep.
const MODULES: Record<string, () => Promise<object>> = {
  "account": () => import("./account/route"),
  "account/export": () => import("./account/export/route"),
  "chat": () => import("./chat/route"),
  "cli/approve": () => import("./cli/approve/route"),
  "cli/sessions": () => import("./cli/sessions/route"),
  "consent/zai": () => import("./consent/zai/route"),
  "projects": () => import("./projects/route"),
  "projects/[id]/brain": () => import("./projects/[id]/brain/route"),
  "projects/[id]/brain/status": () => import("./projects/[id]/brain/status/route"),
  "prompts/[id]/share": () => import("./prompts/[id]/share/route"),
  "settings/api-key": () => import("./settings/api-key/route"),
  "test-run": () => import("./test-run/route"),
};

const load = async (route: string) => (await MODULES[route]()) as Record<string, Handler>;

async function call(route: string, method: string, { query = "", body }: { query?: string; body?: unknown }, headers = {}) {
  const handler = (await load(route))[method];
  const req = new Request(`http://localhost/api/${route}${query}`, {
    method,
    headers: { "content-type": "application/json", origin: new URL(siteUrl()).origin, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return handler(req, { params: Promise.resolve({ id: UUID }) });
}

beforeEach(() => {
  state.aal = "aal1";
  state.tables = [];
});

describe("zweiter Faktor in den API-Routen", () => {
  it("kennt jede Route, entweder mit Prüfung oder mit Grund", () => {
    expect(routes().sort()).toEqual([...Object.keys(REQUIRED), ...Object.keys(EXEMPT)].sort());
  });

  it.each(Object.keys(REQUIRED))("%s führt jede exportierte Methode auf", async (route) => {
    const exported = Object.keys(await load(route)).filter((name) => HTTP_METHODS.includes(name));
    expect(exported.sort()).toEqual(Object.keys(REQUIRED[route]).sort());
  });

  const cases = Object.entries(REQUIRED).flatMap(([route, methods]) =>
    Object.entries(methods).map(([method, request]) => [method, route, request] as const)
  );

  it.each(cases)("%s api/%s antwortet auf AAL1 mit 403", async (method, route, request) => {
    const response = await call(route, method, request);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "aal2_required" });
    expect(state.tables).toEqual([]);
  });

  it("lässt eine Sitzung mit Nachweis weiter", async () => {
    state.aal = "aal2";
    const response = await call("chat", "POST", { body: {} });
    expect(response.status).toBe(400);
  });

  it("lässt ein eingetragenes Terminal ohne Nachweis in den Chat", async () => {
    const response = await call("chat", "POST", { body: {} }, { authorization: "Bearer terminal-token" });
    expect(response.status).toBe(400);
  });
});
