import { existsSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { config, proxy } from "./proxy";

// A static page under the strict nonce policy stays empty: Next can't give its hydration scripts a nonce matching the response,
// the policy blocks them, React never hydrates (csp.ts). This file checks the wiring end to end (real updateSession, real
// isAppPath, real buildCsp/buildStaticCsp), without mocking the decision itself: the wiring is the source of error, not a single
// function on its own.

const getUser = vi.fn();

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getUser } }),
}));

function request(pathname: string, headers?: Record<string, string>) {
  return new NextRequest(new URL(`https://promptprinter.app${pathname}`), { headers });
}

function cspOf(res: Response): string {
  return res.headers.get("Content-Security-Policy") ?? "";
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  getUser.mockResolvedValue({ data: { user: null } });
});

describe("proxy", () => {
  it.each(["/", "/open-source", "/login", "/signup", "/terms", "/docs", "/docs/getting-started"])(
    "gibt %s eine Policy ohne Nonce, aber mit 'unsafe-inline' — hier threadet niemand mehr einen Nonce durch",
    async (path) => {
      const csp = cspOf(await proxy(request(path)));
      expect(csp).not.toMatch(/'nonce-/);
      const scriptSrc = csp.split("; ").find((d) => d.startsWith("script-src")) ?? "";
      expect(scriptSrc).toContain("'unsafe-inline'");
    }
  );

  it.each(["/chats", "/chats/new", "/projects", "/settings", "/usage", "/admin", "/prompts"])(
    "gibt %s weiterhin die strikte Nonce-Policy — hier liest (app)/layout.tsx headers() und threadet sie durch",
    async (path) => {
      // (app) routes need a session; without one updateSession would redirect to /login instead of rendering the route itself and
      // setting this CSP. Signed in, so that this route is what gets checked.
      getUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
      const csp = cspOf(await proxy(request(path)));
      const scriptSrc = csp.split("; ").find((d) => d.startsWith("script-src")) ?? "";
      expect(scriptSrc).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
      // 'unsafe-inline' stays allowed in style-src (Tailwind/Framer, both variants share it): only script-src counts here.
      expect(scriptSrc).not.toContain("'unsafe-inline'");
    }
  );

  // The 404 page (src/app/not-found.tsx) is static like every public page.
  it.each([false, true])(
    "gibt einer toten Adresse die statische Policy (angemeldet: %s)",
    async (signedIn) => {
      if (signedIn) getUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
      const csp = cspOf(await proxy(request("/gibt-es-nicht")));
      expect(csp).not.toMatch(/'nonce-/);
    }
  );

  it("setzt für dieselbe Route bei jeder Anfrage einen anderen Nonce", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    const first = cspOf(await proxy(request("/chats")));
    const second = cspOf(await proxy(request("/chats")));
    expect(first).not.toBe(second);
  });

  // Next passes changed request headers on to rendering as x-middleware-request-<name>.
  it("gibt der Seite denselben Nonce wie der Policy, auch gegen einen mitgeschickten", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    const res = await proxy(request("/chats", { "x-nonce": "vom-client" }));
    const nonce = /'nonce-([^']+)'/.exec(cspOf(res))?.[1];
    expect(nonce).toBeTruthy();
    expect(res.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
    expect(res.headers.get("x-middleware-override-headers")?.split(",")).toContain("x-nonce");
  });

  it("weist eine fremde Anfrage ab, bevor die Sitzung geprüft wird", async () => {
    const res = await proxy(
      new NextRequest(new URL("https://promptprinter.app/api/consent/zai"), {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site" },
      })
    );
    expect(res.status).toBe(403);
    expect(getUser).not.toHaveBeenCalled();
  });

  it("lässt eine Anfrage derselben Seite durch", async () => {
    const res = await proxy(
      new NextRequest(new URL("https://promptprinter.app/api/consent/zai"), {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin" },
      })
    );
    expect(res.status).toBe(200);
  });

  it("die statische Policy ist für jede öffentliche Route dieselbe, ohne Nonce-Zufall", async () => {
    const first = cspOf(await proxy(request("/open-source")));
    const second = cspOf(await proxy(request("/open-source")));
    expect(first).toBe(second);
  });
});

describe("proxy: für welche Pfade Next ihn aufruft", () => {
  const matches = (url: string) => unstable_doesMiddlewareMatch({ config, url });

  it.each(["/", "/chats", "/chats/new", "/login", "/api/chat", "/api/cli/device", "/gibt-es-nicht", "/skill/pp.zip", "/robots.txt"])(
    "läuft für %s",
    (url) => {
      expect(matches(url)).toBe(true);
    }
  );

  it.each([
    "/_next/static/chunks/a.js",
    "/_next/image?url=%2Fa.png&w=64&q=75",
    "/favicon.ico",
    "/mascot/dolphin-idle.png",
    "/og/docs/getting-started.png",
    "/a.svg",
    "/a.webp",
  ])("läuft nicht für %s", (url) => {
    expect(matches(url)).toBe(false);
  });
});

// Next 16 calls the convention "proxy"; the build rejects a `middleware.ts` next to it, alone it would run on the edge runtime
// under the deprecated convention.
describe("proxy: die Konvention", () => {
  it("steht in src/proxy.ts, ohne eine zweite Datei der alten Konvention und ohne gewählte Laufzeit", () => {
    expect(existsSync("src/proxy.ts")).toBe(true);
    for (const old of ["src/middleware.ts", "src/middleware.js", "middleware.ts", "middleware.js"]) {
      expect(existsSync(old), old).toBe(false);
    }
    expect(Object.keys(config)).toEqual(["matcher"]);
  });
});
