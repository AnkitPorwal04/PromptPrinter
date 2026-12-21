import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCsp, buildStaticCsp, thirdPartiesFor, type ThirdParties } from "@/server/security/csp";
import { isAppPath } from "@/shared/lib/app-routes";

afterEach(() => {
  vi.unstubAllEnvs();
});

const TURNSTILE: ThirdParties = { turnstile: true };

const directive = (csp: string, name: string) =>
  csp.split("; ").find((d) => d === name || d.startsWith(`${name} `)) ?? "";

describe("buildCsp", () => {
  it("includes the nonce in script-src and nowhere it could be reused for style", () => {
    const csp = buildCsp("test-nonce-123");
    expect(csp).toContain("script-src 'self' 'nonce-test-nonce-123'");
    expect(csp).not.toMatch(/style-src[^;]*nonce/);
  });

  it("allows Turnstile's script and iframe where the page loads it, blocks framing of the app itself", () => {
    const csp = buildCsp("n", TURNSTILE);
    expect(csp).toContain("script-src 'self' 'nonce-n' https://challenges.cloudflare.com");
    expect(csp).toContain("frame-src https://challenges.cloudflare.com");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it("adds the Supabase project origin to connect-src when configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abcxyz.supabase.co");
    expect(buildCsp("n")).toContain("connect-src 'self' https://abcxyz.supabase.co");
    expect(buildCsp("n", TURNSTILE)).toContain(
      "connect-src 'self' https://challenges.cloudflare.com https://abcxyz.supabase.co"
    );
  });

  it("omits the Supabase origin from connect-src when unset", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    expect(buildCsp("n")).toContain("connect-src 'self';");
    expect(buildCsp("n", TURNSTILE)).toContain("connect-src 'self' https://challenges.cloudflare.com;");
  });

  // The preview images of chat attachments are signed addresses on the Supabase origin (features/chat/lib/attachment-store.ts).
  // Without the entry the browser would block every photo.
  it("adds the Supabase project origin to img-src as well, for attachment previews", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abcxyz.supabase.co");
    const csp = buildCsp("n");
    const imgSrc = csp.split("; ").find((d) => d.startsWith("img-src")) ?? "";
    expect(imgSrc).toContain("https://abcxyz.supabase.co");
  });

  it("omits the Supabase origin from img-src when unset, instead of a broken empty entry", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const csp = buildCsp("n");
    const imgSrc = csp.split("; ").find((d) => d.startsWith("img-src")) ?? "";
    expect(imgSrc).toBe("img-src 'self' data:");
  });

  // The profile picture upload is removed (#158). A host from which no code shows an image is just one more source for an
  // injected markup hole.
  it.each([
    ["Google-Avatare", "lh3.googleusercontent.com"],
    ["GitHub-Avatare", "avatars.githubusercontent.com"],
  ])("laesst keine %s mehr als Bildquelle zu", (_name, host) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abcxyz.supabase.co");
    expect(buildCsp("n")).not.toContain(host);
    expect(buildStaticCsp()).not.toContain(host);
  });

  it("allows 'unsafe-eval' outside production only (Next dev/Fast Refresh needs eval)", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(buildCsp("n")).toContain("'unsafe-eval'");

    vi.stubEnv("NODE_ENV", "production");
    expect(buildCsp("n")).not.toContain("'unsafe-eval'");
  });

  it("allows the Turnstile challenge to be framed, and nothing else", () => {
    expect(directive(buildCsp("n", TURNSTILE), "frame-src")).toBe("frame-src https://challenges.cloudflare.com");
  });

  it("blocks plugins and restricts base/form targets to same-origin", () => {
    const csp = buildCsp("n");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
  });
});

// A route only gets the third party it includes. There is no payment provider any more; no policy names one.
describe("Drittanbieter pro Route", () => {
  it("gibt ohne Angabe keinem Drittanbieter etwas frei, in keiner Direktive", () => {
    for (const csp of [buildCsp("n"), buildStaticCsp()]) {
      expect(csp).not.toContain("cloudflare");
      expect(csp).not.toContain("lemonsqueezy");
    }
  });

  it("sperrt Frames ausdrücklich, wenn die Seite keinen einbettet", () => {
    // If frame-src is missing, the browser falls back to default-src ('self').
    expect(directive(buildCsp("n"), "frame-src")).toBe("frame-src 'none'");
    expect(directive(buildStaticCsp(), "frame-src")).toBe("frame-src 'none'");
  });

  it("gibt Turnstile dort frei, wo es gebraucht wird, und sonst keinen Host", () => {
    for (const csp of [buildCsp("n", TURNSTILE), buildStaticCsp(TURNSTILE)]) {
      expect(csp).toContain("challenges.cloudflare.com");
      expect(csp).not.toContain("lemonsqueezy");
    }
  });

  it("sperrt Inline-Event-Handler in beiden Policies", () => {
    expect(directive(buildCsp("n", TURNSTILE), "script-src-attr")).toBe("script-src-attr 'none'");
    expect(directive(buildStaticCsp(TURNSTILE), "script-src-attr")).toBe("script-src-attr 'none'");
  });

  // Vercel Speed Insights (shared/providers/site-speed-insights.tsx) needs no entry: the script lives under
  // /_vercel/speed-insights/ on our own address, and the measurements go back there. That only holds as long as nobody sets
  // scriptSrc/endpoint to a foreign host. Then this test fails and reminds that csp.ts must follow.
  it("lässt Speed Insights ohne Fremd-Host zu, Skript und Messwerte laufen über 'self'", () => {
    for (const csp of [buildCsp("n"), buildStaticCsp()]) {
      expect(directive(csp, "script-src")).toContain("'self'");
      expect(directive(csp, "connect-src")).toContain("'self'");
      expect(csp).not.toContain("vercel");
    }
  });
});

describe("thirdPartiesFor", () => {
  const none = { turnstile: false };

  it.each([
    ["/login", { turnstile: true }],
    ["/signup", { turnstile: true }],
    ["/reset-password", { turnstile: true }],
    ["/contact", { turnstile: true }],
  ])("%s -> %j", (path, expected) => {
    expect(thirdPartiesFor(path)).toEqual(expected);
  });

  it.each(["/", "/docs", "/docs/chat-with-finn", "/terms", "/privacy", "/chats/new", "/settings", "/usage", "/open-source"])(
    "%s bekommt nichts",
    (path) => {
      expect(thirdPartiesFor(path)).toEqual(none);
    }
  );

  it("gibt Turnstile NICHT für /reset-password/update frei, das Formular bindet es nicht ein", () => {
    expect(thirdPartiesFor("/reset-password/update")).toEqual(none);
  });

  it("nimmt einen angehängten Schrägstrich nicht als andere Seite", () => {
    expect(thirdPartiesFor("/login/")).toEqual({ turnstile: true });
    expect(thirdPartiesFor("/")).toEqual(none);
  });

  it("schliesst Pfade mit gleichem Anfang nicht versehentlich ein", () => {
    expect(thirdPartiesFor("/login-extra")).toEqual(none);
    expect(thirdPartiesFor("/login/x")).toEqual(none);
  });
});

// Marketing, auth, legal texts and help are static, nobody threads a nonce there to Next's own hydration scripts. Under the
// strict nonce-only policy the CSP blocked them, React never hydrated: an empty page plus "Uncaught Error: Connection
// closed" from Turnstile. buildStaticCsp() is the policy for exactly these routes.
describe("buildStaticCsp", () => {
  it("carries no nonce token at all", () => {
    // The actual bug in one sentence: a nonce that nothing on the page carries blocks Next's own scripts just as surely as no
    // permission at all. This policy must therefore never contain a 'nonce-…' token, whatever the value.
    expect(buildStaticCsp()).not.toMatch(/'nonce-/);
    expect(buildStaticCsp(TURNSTILE)).not.toMatch(/'nonce-/);
  });

  it("allows inline execution via 'unsafe-inline' instead, so Next's own scripts run", () => {
    for (const parties of [undefined, TURNSTILE]) {
      expect(directive(buildStaticCsp(parties), "script-src")).toContain("'unsafe-inline'");
    }
  });

  it("never combines a nonce with unsafe-inline in the same directive", () => {
    // Browser rule (CSP3): 'unsafe-inline' is ignored as soon as a nonce/hash is in the SAME directive. If that applied here,
    // buildStaticCsp() would in practice block just like buildCsp() does without a matching nonce; the test pins down that the
    // two variants can never overlap.
    const scriptSrc = directive(buildStaticCsp(TURNSTILE), "script-src");
    expect(scriptSrc).not.toMatch(/'nonce-/);
    expect(scriptSrc).toContain("'unsafe-inline'");
  });

  it("allows Turnstile where a public route loads it (/login, /signup, /reset-password, /contact)", () => {
    const csp = buildStaticCsp(TURNSTILE);
    expect(csp).toContain("https://challenges.cloudflare.com");
    expect(csp).toContain("frame-src https://challenges.cloudflare.com");
  });

  it("still reaches Supabase directly from the browser (login/signup forms)", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abcxyz.supabase.co");
    expect(buildStaticCsp(TURNSTILE)).toContain(
      "connect-src 'self' https://challenges.cloudflare.com https://abcxyz.supabase.co"
    );
    expect(buildStaticCsp()).toContain("connect-src 'self' https://abcxyz.supabase.co");
  });

  it("shares every other directive verbatim with buildCsp, only script-src differs", () => {
    for (const parties of [undefined, TURNSTILE]) {
      const strict = buildCsp("irrelevant-for-this-comparison", parties);
      const staticCsp = buildStaticCsp(parties);
      const directivesOf = (csp: string) =>
        new Map(csp.split("; ").map((d) => [d.split(" ")[0], d]));

      const strictDirectives = directivesOf(strict);
      const staticDirectives = directivesOf(staticCsp);

      expect([...staticDirectives.keys()].sort()).toEqual([...strictDirectives.keys()].sort());
      for (const [name, value] of staticDirectives) {
        if (name === "script-src") continue;
        expect(value).toBe(strictDirectives.get(name));
      }
    }
  });

  it("still blocks plugins and restricts base/form targets to same-origin", () => {
    const csp = buildStaticCsp();
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  // The decision from #238 as a test: whoever switches the three sign-in pages to the nonce policy changes it deliberately.
  it.each(["/login", "/signup", "/reset-password"])(
    "%s bleibt statisch: 'unsafe-inline' ohne Nonce, Inline-Handler gesperrt, nur Turnstile als Drittanbieter",
    (path) => {
      expect(isAppPath(path)).toBe(false);
      const csp = buildStaticCsp(thirdPartiesFor(path));
      const scriptSrc = directive(csp, "script-src");
      expect(scriptSrc).toContain("'unsafe-inline'");
      expect(scriptSrc).not.toMatch(/'nonce-/);
      expect(scriptSrc).toContain("https://challenges.cloudflare.com");
      expect(csp).not.toContain("lemonsqueezy");
      expect(directive(csp, "script-src-attr")).toBe("script-src-attr 'none'");
    }
  );
});
