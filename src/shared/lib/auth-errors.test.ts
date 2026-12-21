import { describe, expect, it } from "vitest";
import { isMailCooldownError, mailCooldownMessage, translateAuthError, UNKNOWN_AUTH_ERROR } from "./auth-errors";

describe("translateAuthError", () => {
  it("translates known Supabase error strings", () => {
    expect(translateAuthError("Invalid login credentials")).toBe("Wrong email or password");
    expect(translateAuthError("Email not confirmed")).toContain("not confirmed yet");
    expect(translateAuthError("User already registered")).toContain("already registered");
  });

  it("passes through an unrecognized message unchanged", () => {
    expect(translateAuthError("Something odd happened at db-3.internal")).toBe(UNKNOWN_AUTH_ERROR);
  });

  // GoTrue's mail cooldown reports as "For security purposes, you can only request this after N seconds." — a form that neither
  // contains the words "rate limit" nor was recognised before, and so was passed through raw in English.
  describe("GoTrues Mail-Cooldown (M-10)", () => {
    it("erkennt die benannte rate-limit-Form", () => {
      expect(isMailCooldownError("Email rate limit exceeded")).toBe(true);
    });

    it("erkennt die unbenannte Cooldown-Form ohne das Wort 'rate limit'", () => {
      expect(
        isMailCooldownError("For security purposes, you can only request this after 51 seconds.")
      ).toBe(true);
    });

    it("haelt eine unverwandte Meldung nicht faelschlich fuer einen Cooldown", () => {
      expect(isMailCooldownError("Invalid login credentials")).toBe(false);
    });

    it("uebersetzt die Cooldown-Meldung, mit der genannten Wartezeit", () => {
      expect(translateAuthError("For security purposes, you can only request this after 51 seconds.")).toBe(
        "Please wait 51 more seconds before you request another email."
      );
    });

    it("faellt auf eine generische Meldung zurueck, wenn keine Sekundenzahl steckt", () => {
      expect(mailCooldownMessage("Email rate limit exceeded")).toBe(
        "Too many attempts, please wait a moment."
      );
    });

    // 0 is a valid but falsy number of seconds: `seconds ? ... : ...` would wrongly have treated it as "no number found".
    it("zeigt 0 Sekunden korrekt an, statt auf die generische Meldung zurueckzufallen", () => {
      expect(
        translateAuthError("For security purposes, you can only request this after 0 seconds.")
      ).toBe("Please wait 0 more seconds before you request another email.");
    });
  });
});
