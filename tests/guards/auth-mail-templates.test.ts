import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The auth mail templates (supabase/templates/*.html). They lie in the repository because they are part of the contract with the
// app and would otherwise stand unchecked in the dashboard: a link that doesn't run through /auth/callback breaks password reset
// and confirmation SILENTLY, only in production (locally mail is off). This test pins what the route expects
// (src/app/auth/callback/route.ts): `token_hash` + `type`, a `next` that is an app path, and no way around the route.
// Dashboard and repository can still drift apart: the test sees only the files. Whoever changes a template pastes it again into
// the dashboard (docs/SETUP.md, "Auth emails").

const ROOT = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n");

/** Template → `type` of the route (EmailOtpType) and the fixed `next` in the link. */
const TEMPLATES = {
  confirmation: { type: "signup", next: "/chats/new" },
  recovery: { type: "recovery", next: "/reset-password/update" },
  email_change: { type: "email_change", next: "/settings" },
  invite: { type: "invite", next: "/chats/new" },
} as const;

const config = read("supabase/config.toml");

describe("Auth-Mail-Vorlagen", () => {
  it("es gibt genau diese vier Dateien, keine vergessene", () => {
    const files = readdirSync(join(ROOT, "supabase", "templates"))
      .filter((f) => f.endsWith(".html"))
      .sort();
    expect(files).toEqual(Object.keys(TEMPLATES).map((n) => `${n}.html`).sort());
  });

  describe.each(Object.entries(TEMPLATES))("%s", (name, { type, next }) => {
    const html = read(`supabase/templates/${name}.html`);
    const links = [...html.matchAll(/href="([^"]*token_hash[^"]*)"/g)].map((m) => m[1]);

    it("verlinkt über /auth/callback mit token_hash, type und next, fest aus der Site-URL", () => {
      // Button AND visible link for copying: two places, the same address.
      expect(links.length).toBeGreaterThanOrEqual(2);
      expect(new Set(links).size, "Knopf und Kopier-Link müssen gleich sein").toBe(1);
      expect(links[0]).toBe(`{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=${type}&next=${next}`);
    });

    it("hat keinen Weg an der Route vorbei und keine fremde Adresse", () => {
      // ConfirmationURL runs through Supabase's /verify and needs the PKCE cookie of the same browser: the link would break in another browser.
      expect(html).not.toContain(".ConfirmationURL");
      expect(html).not.toContain(".Token }}");
      // RedirectTo is determined by whoever requests the mail, also a stranger through Supabase directly: a token_hash passed along in
      // it would stand before the real one (sign-in CSRF, #376).
      expect(html).not.toContain(".RedirectTo");
      // Every address comes from a template variable, never hard-coded.
      expect(html).not.toMatch(/https?:\/\//);
      // No image, no script, no tracking pixel: a mail with an external resource would be one more recipient in the privacy policy.
      expect(html).not.toMatch(/<(img|script|iframe|link|style)\b/i);
    });

    it("ist englisch und trägt den Hinweis für den Fall, dass die Mail nicht angefordert war", () => {
      expect(html).toMatch(/<html lang="en">/);
      expect(html).toMatch(/ignore this email/);
      expect(html).toContain("{{ .SiteURL }}/legal-notice");
    });

    it("steht in supabase/config.toml mit Betreff und diesem Pfad", () => {
      const block = config.match(new RegExp(`\\[auth\\.email\\.template\\.${name}\\]\\n([^\\[]*)`));
      expect(block, `kein [auth.email.template.${name}] in config.toml`).not.toBeNull();
      expect(block![1]).toMatch(/^subject = "[^"]{8,}"$/m);
      expect(block![1]).toContain(`content_path = "./supabase/templates/${name}.html"`);
      expect(existsSync(join(ROOT, "supabase", "templates", `${name}.html`))).toBe(true);
    });
  });

  it("jeder Betreff ist einmalig (sonst sind zwei Mails im Postfach nicht auseinanderzuhalten)", () => {
    const subjects = [...config.matchAll(/\[auth\.email\.template\.\w+\]\nsubject = "([^"]+)"/g)].map((m) => m[1]);
    expect(subjects).toHaveLength(Object.keys(TEMPLATES).length);
    expect(new Set(subjects).size).toBe(subjects.length);
  });

  it("die Route löst die types der Vorlagen ein, nur den E-Mail-Wechsel nicht", () => {
    const route = read("src/app/auth/callback/route.ts");
    expect(route).toContain("verifyOtp({ type, token_hash: tokenHash })");
    const list = route.match(/const MAIL_TYPES = \[([^\]]*)\] as const;/);
    expect(list, "MAIL_TYPES fehlt in der Route").not.toBeNull();
    const accepted = [...list![1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
    // The app offers no email change, so its template stays without a counterpart in the route.
    const redeemed = Object.values(TEMPLATES)
      .map(({ type }) => type as string)
      .filter((type) => type !== "email_change");
    expect(accepted.sort()).toEqual(redeemed.sort());
  });
});
