import { describe, expect, it } from "vitest";
import { needsFreshDocument, thirdPartiesFor } from "./third-party-paths";

describe("needsFreshDocument", () => {
  // The ways that showed up as "The human check could not be loaded".
  it.each([
    ["/", "/login", "Startseite → Login"],
    ["/", "/signup", "Startseite → Registrieren"],
    ["/chats/new", "/login", "Abmelden aus der App → Login"],
    ["/open-source", "/login", "Open Source → Login"],
    ["/docs", "/contact", "Hilfe → Kontakt (Captcha im Formular)"],
    ["/", "/reset-password", "Startseite → Passwort vergessen"],
  ])("verlangt ein neues Dokument: %s → %s (%s)", (from, to) => {
    expect(needsFreshDocument(from, to)).toBe(true);
  });

  it.each([
    ["/login", "/signup", "beide mit Turnstile"],
    ["/login", "/reset-password", "beide mit Turnstile"],
    ["/signup", "/contact", "beide mit Turnstile"],
    ["/login", "/", "Ziel braucht nichts"],
    ["/", "/terms", "beide brauchen nichts"],
    ["/chats/new", "/settings", "beide brauchen nichts"],
    ["/open-source", "/docs", "beide brauchen nichts"],
    ["/login", "/login", "derselbe Pfad"],
  ])("lässt es bei %s → %s (%s)", (from, to) => {
    expect(needsFreshDocument(from, to)).toBe(false);
  });

  it("ignoriert einen abschliessenden Schrägstrich", () => {
    expect(needsFreshDocument("/", "/login/")).toBe(true);
    expect(needsFreshDocument("/login/", "/signup")).toBe(false);
  });

  it("hält /reset-password/update draussen: die Seite bindet Turnstile nicht ein", () => {
    expect(needsFreshDocument("/", "/reset-password/update")).toBe(false);
    expect(thirdPartiesFor("/reset-password/update")).toEqual({ turnstile: false });
  });
});
