import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Die deutschen Auth-Mail-Vorlagen (supabase/templates/*.html, Betriebs-Audit M9).
//
// Sie liegen im Repository, weil sie ein Teil des Vertrags mit der App sind und im
// Dashboard sonst ungeprüft stehen: ein Link, der nicht über /auth/callback läuft,
// bricht den Passwort-Reset und die Bestätigung STUMM, erst in Produktion (lokal
// ist Mail aus). Dieser Test hält fest, was die Route erwartet
// (src/app/auth/callback/route.ts): `token_hash` + `type`, ein `next`, das ein
// App-Pfad ist, und keinen Weg an der Route vorbei.
//
// Dashboard und Repository können trotzdem auseinanderlaufen: der Test sieht nur
// die Dateien. Wer eine Vorlage ändert, fügt sie im Dashboard neu ein
// (docs/SETUP.md, "Auth emails").

const ROOT = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n");

/** Vorlage → `type` der Route (EmailOtpType) und das feste `next` im Link. */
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
      // Knopf UND sichtbarer Link zum Kopieren: zwei Stellen, dieselbe Adresse.
      expect(links.length).toBeGreaterThanOrEqual(2);
      expect(new Set(links).size, "Knopf und Kopier-Link müssen gleich sein").toBe(1);
      expect(links[0]).toBe(`{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=${type}&next=${next}`);
    });

    it("hat keinen Weg an der Route vorbei und keine fremde Adresse", () => {
      // ConfirmationURL führt über Supabases /verify und braucht den PKCE-Cookie
      // desselben Browsers: der Link bräche in einem anderen Browser.
      expect(html).not.toContain(".ConfirmationURL");
      expect(html).not.toContain(".Token }}");
      // RedirectTo bestimmt, wer die Mail anfordert, auch ein Fremder über Supabase direkt: ein darin
      // mitgegebenes token_hash stünde vor dem echten (Anmelde-CSRF, #376).
      expect(html).not.toContain(".RedirectTo");
      // Jede Adresse kommt aus einer Vorlagenvariable, nie fest eingetragen.
      expect(html).not.toMatch(/https?:\/\//);
      // Kein Bild, kein Skript, kein Tracking-Pixel: eine Mail mit externer
      // Ressource wäre ein Empfänger mehr in der Datenschutzerklärung.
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
    // Die App bietet keinen E-Mail-Wechsel an, seine Vorlage bleibt deshalb ohne Gegenstück in der Route.
    const redeemed = Object.values(TEMPLATES)
      .map(({ type }) => type as string)
      .filter((type) => type !== "email_change");
    expect(accepted.sort()).toEqual(redeemed.sort());
  });
});
