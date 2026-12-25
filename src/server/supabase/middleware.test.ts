import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { updateSession } from "@/server/supabase/middleware";
import { safeNextPath } from "@/shared/lib/site-url";

// QA finding C-6. This is the gate that decides who sees the app at all, and it
// had no test — including after /admin was added to the protected list, where a
// forgotten entry means an operations page reachable while signed out.

const getUser = vi.fn();
const getClaims = vi.fn();

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getUser, getClaims } }),
}));

function request(pathname: string) {
  return new NextRequest(new URL(`https://promptprinter.app${pathname}`));
}

function locationOf(res: Response): string | null {
  return res.headers.get("location");
}

/** Where NextResponse.rewrite() points; null for a pass-through or redirect. */
function rewriteOf(res: Response): string | null {
  return res.headers.get("x-middleware-rewrite");
}

describe("updateSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    getUser.mockResolvedValue({ data: { user: null } });
  });

  describe("zweiter Faktor", () => {
    const enrolled = { id: "u1", factors: [{ status: "verified" }] };

    it("schickt eine App-Seite zum Nachweis, solange die Sitzung ihn nicht erbracht hat, und behält das Ziel", async () => {
      getUser.mockResolvedValue({ data: { user: enrolled } });
      getClaims.mockResolvedValue({ data: { claims: { aal: "aal1" } } });
      const res = await updateSession(
        new NextRequest(new URL("https://promptprinter.app/settings?tab=x")),
        new Headers()
      );
      const location = new URL(locationOf(res)!);
      expect(location.pathname).toBe("/login/second-factor");
      expect(location.searchParams.get("next")).toBe("/settings?tab=x");
    });

    it("lässt die Sitzung mit Nachweis durch", async () => {
      getUser.mockResolvedValue({ data: { user: enrolled } });
      getClaims.mockResolvedValue({ data: { claims: { aal: "aal2" } } });
      const res = await updateSession(request("/settings"), new Headers());
      expect(locationOf(res)).toBeNull();
    });

    it("fragt für ein Konto ohne Faktor gar nicht erst", async () => {
      getUser.mockResolvedValue({ data: { user: { id: "u1", factors: [] } } });
      const res = await updateSession(request("/settings"), new Headers());
      expect(locationOf(res)).toBeNull();
      expect(getClaims).not.toHaveBeenCalled();
    });

    it("hält öffentliche Seiten nicht auf: der Nachweis selbst und der Reset liegen dort", async () => {
      getUser.mockResolvedValue({ data: { user: enrolled } });
      getClaims.mockResolvedValue({ data: { claims: { aal: "aal1" } } });
      for (const path of ["/reset-password/update", "/auth/callback", "/login/second-factor"]) {
        expect(locationOf(await updateSession(request(path), new Headers())), path).toBeNull();
      }
    });
  });

  describe("signed out", () => {
    it.each([
      "/chats",
      "/chats/new",
      "/projects",
      "/settings",
      "/usage",
      "/admin",
      // Security-Audit finding M-7: /prompts existed for a full release without
      // being on the old protected-prefix list. The (app) layout still caught
      // it, so nothing leaked — but the list had demonstrably drifted from the
      // route tree, which is why the default is now inverted.
      "/prompts",
    ])("sends %s to the login page", async (path) => {
      const res = await updateSession(request(path), new Headers());
      expect(locationOf(res)).toContain("/login");
    });

    // The point of the inversion: a page nobody remembered to classify is
    // guarded, not exposed. This path does not exist today — that is the test.
    // Guarded means a 404, not a trip to /login: a dead address that redirects
    // to a page answering 200 never leaves a search index.
    it("answers an unknown path with the 404 page instead of letting it through", async () => {
      const res = await updateSession(request("/some-future-page"), new Headers());
      expect(locationOf(res)).toBeNull();
      expect(rewriteOf(res)).toBe("https://promptprinter.app/__not-found");
    });

    it("drops the query string of a dead address from the rewrite", async () => {
      const res = await updateSession(request("/some-future-page?ref=abc"), new Headers());
      expect(rewriteOf(res)).toBe("https://promptprinter.app/__not-found");
    });

    it.each(["/chats", "/projects/abc", "/settings"])(
      "does not turn the app path %s into a 404",
      async (path) => {
        const res = await updateSession(request(path), new Headers());
        expect(rewriteOf(res)).toBeNull();
      }
    );

    it("remembers where the user was headed", async () => {
      const res = await updateSession(request("/projects"), new Headers());
      expect(locationOf(res)).toContain("next=%2Fprojects");
    });

    // The query belongs to the target (#396): `?from=<id>` opens the chat with the starting prompt. The form reads `next` through
    // safeNextPath, so the test checks with the same function.
    it.each([
      "/chats/new?from=6f8a1c2e-0000-4000-8000-000000000001",
      "/projects/abc/chats/new?from=6f8a1c2e-0000-4000-8000-000000000001&tab=x",
      "/prompts?q=a%26b%3Dc",
      "/cli?code=ABCD-2345",
      // A `next` of the target address stays part of the target and does not override the sign-in.
      "/chats?next=https%3A%2F%2Fevil.example",
    ])("behält %s samt Abfrage als Ziel und nimmt keinen Parameter mit nach /login", async (target) => {
      const res = await updateSession(request(target), new Headers());
      const location = new URL(locationOf(res)!);
      expect(location.origin).toBe("https://promptprinter.app");
      expect(location.pathname).toBe("/login");
      expect([...location.searchParams.keys()]).toEqual(["next"]);
      expect(safeNextPath(location.searchParams.get("next"))).toBe(target);
    });

    it.each([
      "/",
      "/open-source",
      "/docs",
      "/docs/getting-started",
      "/login",
      "/signup",
      "/reset-password/update",
      "/legal-notice",
      "/terms",
      "/cookies",
      "/acceptable-use",
      "/privacy",
      "/contact",
      "/about",
      "/compare",
      "/compare/prompt-templates",
      "/robots.txt",
      "/sitemap.xml",
      "/llms.txt",
      "/auth/callback",
    ])("leaves the public page %s alone", async (path) => {
      const res = await updateSession(request(path), new Headers());
      expect(locationOf(res)).toBeNull();
    });

    // API routes must answer for themselves: each already returns a 401 JSON
    // problem response. A 302 to an HTML login page would be mis-parsed by
    // every caller, and /api/health has to stay reachable for uptime checks,
    // which never carry a session.
    it.each([
      "/api/health",
      "/api/chat",
      "/api/projects",
      "/api/account",
      "/api/settings/api-key",
    ])("never redirects %s", async (path) => {
      const res = await updateSession(request(path), new Headers());
      expect(locationOf(res)).toBeNull();
    });

    // A public PREFIX must not accidentally cover a longer, unrelated path.
    it("does not treat /docsomething as being under /docs", async () => {
      const res = await updateSession(request("/docsomething"), new Headers());
      expect(rewriteOf(res)).toBe("https://promptprinter.app/__not-found");
    });

    // Same for the app's own prefixes: /chatsomething is not an app page, so
    // it must not send anyone to the login form either.
    it("does not treat /chatsomething as being under /chats", async () => {
      const res = await updateSession(request("/chatsomething"), new Headers());
      expect(locationOf(res)).toBeNull();
      expect(rewriteOf(res)).toBe("https://promptprinter.app/__not-found");
    });
  });

  it("serves the manifest without a signed-in session or a session lookup", async () => {
    const res = await updateSession(request("/manifest.webmanifest"), new Headers());
    expect(locationOf(res)).toBeNull();
    expect(rewriteOf(res)).toBeNull();
    expect(getUser).not.toHaveBeenCalled();
  });

  describe("signed in", () => {
    beforeEach(() => {
      getUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    });

    it.each(["/chats", "/projects", "/settings", "/usage", "/admin", "/prompts"])(
      "lets %s through",
      async (path) => {
        const res = await updateSession(request(path), new Headers());
        expect(locationOf(res)).toBeNull();
      }
    );

    it.each(["/login", "/signup"])("redirects %s into the app", async (path) => {
      const res = await updateSession(request(path), new Headers());
      expect(locationOf(res)).toContain("/chats/new");
    });

    it("does not redirect a password reset, which is not the login page", async () => {
      const res = await updateSession(request("/reset-password"), new Headers());
      expect(locationOf(res)).toBeNull();
    });

    // Signed in, a dead address simply falls through to Next, which answers
    // with its own 404. No rewrite needed, nothing to hide.
    it("leaves an unknown path to Next's own 404", async () => {
      const res = await updateSession(request("/some-future-page"), new Headers());
      expect(locationOf(res)).toBeNull();
      expect(rewriteOf(res)).toBeNull();
    });
  });

  // Without Supabase configured there is no session to check and nothing the
  // guard could meaningfully decide; the request passes and the routes' own
  // server-side checks (every (app) page redirects on a missing user) take over.
  it("passes through when Supabase is not configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    const res = await updateSession(request("/chats"), new Headers());
    expect(locationOf(res)).toBeNull();
    expect(getUser).not.toHaveBeenCalled();
  });
});
