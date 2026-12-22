import { describe, expect, it } from "vitest";
import {
  MIN_PASSWORD_LENGTH,
  PASSWORD_COMMON_MESSAGE,
  PASSWORD_PERSONAL_MESSAGE,
  PASSWORD_RULE_HINT,
  PASSWORD_TOO_SHORT_MESSAGE,
  isPasswordLongEnough,
  weakPasswordMessage,
  weakPasswordReason,
} from "./password";
import { COMMON_BASE_WORDS, COMMON_PASSWORDS } from "./common-passwords";

// Security-Audit finding M-5. The rule used to be the literal 8 copied into
// four files; these lock the single source of truth in place and keep the two
// user-facing sentences derived from it rather than retyped.
describe("password rule", () => {
  it("requires at least 10 characters", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(10);
  });

  it("rejects anything shorter", () => {
    expect(isPasswordLongEnough("x".repeat(MIN_PASSWORD_LENGTH - 1))).toBe(false);
  });

  it("accepts exactly the minimum", () => {
    expect(isPasswordLongEnough("x".repeat(MIN_PASSWORD_LENGTH))).toBe(true);
  });

  it("accepts longer", () => {
    expect(isPasswordLongEnough("x".repeat(MIN_PASSWORD_LENGTH + 20))).toBe(true);
  });

  it("rejects an empty password", () => {
    expect(isPasswordLongEnough("")).toBe(false);
  });

  // Both strings are shown to users; deriving them means raising the constant
  // can't leave a form telling people the old number.
  it("derives both user-facing sentences from the constant", () => {
    expect(PASSWORD_RULE_HINT).toContain(String(MIN_PASSWORD_LENGTH));
    expect(PASSWORD_TOO_SHORT_MESSAGE).toContain(String(MIN_PASSWORD_LENGTH));
  });
});

// Supabase's check against leaked passwords is off (paid plan), and ten characters don't stop "password123": that is eleven. The
// local check is the second hurdle without a third-party service.
describe("weakPasswordReason", () => {
  it("takes a run of characters as a sequence from six on, and only if every step fits", () => {
    expect(weakPasswordReason("ijklm")).toBeNull();
    expect(weakPasswordReason("ijklmn")).toBe("common");
    expect(weakPasswordReason("nmlkji")).toBe("common");
    expect(weakPasswordReason("bijklmnopq")).toBeNull();
  });

  it("looks for the own address from four characters on", () => {
    expect(weakPasswordReason("7xq-kasu-9wz", "kasu@example.com")).toBe("personal");
    expect(weakPasswordReason("7xq-kas-9wzt", "kas@example.com")).toBeNull();
  });

  it.each([
    "1234567890",
    "qwertyuiop",
    "1q2w3e4r5t",
    "QWERTYUIOP", // upper/lower case changes nothing
    "passwordpassword",
  ])("weist das bekannte Passwort %s ab", (password) => {
    expect(weakPasswordReason(password)).toBe("common");
  });

  it.each([
    "Password123",
    "password1234567",
    "Password2024!",
    "Passwort12345",
    "Welcome2024!!",
    "iloveyou2020",
    "Qwerty1234567",
    "PromptPrinter2026",
    "123password456",
    "Summer2024!!",
  ])("weist ein bekanntes Wort mit Ziffern an den Rändern ab: %s", (password) => {
    expect(weakPasswordReason(password)).toBe("common");
  });

  it.each([
    "P@ssw0rd!!",
    "P@ssw0rd2024",
    "Pa$$w0rd123!",
    "W3lc0me2024!",
    "$ecret12345",
    "@dmin123456",
    "l3tm31n2024",
  ])("löst Leetspeak auf: %s", (password) => {
    expect(weakPasswordReason(password)).toBe("common");
  });

  it.each([
    ["aaaaaaaaaaaa", "ein Zeichen wiederholt"],
    ["abcdefghijkl", "eine aufsteigende Folge"],
    ["lkjihgfedcba", "eine absteigende Folge"],
    ["mnopqrstuvwx", "eine Folge mitten im Alphabet"],
    ["abababababab", "ein wiederholter Block"],
    ["xyzxyzxyzxyz", "ein wiederholter längerer Block"],
  ])("erkennt das Muster %s (%s)", (password) => {
    expect(weakPasswordReason(password)).toBe("common");
  });

  it("weist ein Passwort ab, das die eigene E-Mail-Adresse enthält", () => {
    expect(weakPasswordReason("xx-kasumbajrami-xx", "kasumbajrami7@gmail.com")).toBe("personal");
    expect(weakPasswordReason("Kasum.Bajrami!2024", "kasum.bajrami@example.com")).toBe("personal");
  });

  it("prüft die E-Mail nur, wenn eine gegeben ist, und erst ab vier Zeichen im Namensteil", () => {
    expect(weakPasswordReason("xx-kasumbajrami-xx")).toBeNull();
    // "ab" is short enough to sit by chance in every second password.
    expect(weakPasswordReason("kab-ist-eine-gute-idee", "ab@example.com")).toBeNull();
  });

  it("nimmt den Teil VOR dem @, nicht die Domain", () => {
    expect(weakPasswordReason("meinegmailadresse-ist-geheim-x", "kasum@gmail.com")).toBeNull();
  });

  // The flip side counts just as much: a check that rejects good passwords drives people to bad ones. These are ordinary, good inputs.
  it.each([
    "correct horse battery staple",
    "Tr0ub4dor&3-xyz-Basel",
    "k9#Lm2$vQ8wZp",
    "mein-hund-heisst-bello-1987",
    "Sommer in Basel 2024", // contains a base word, but is more than the word
    "Der Hund Bellt Nachts",
    "7Dkq-xP2m-Lw9z",
    "passwordmanagerrocks", // base word as a substring, not as the core
    "adminpanelfuermich1",
  ])("lässt %s durch", (password) => {
    expect(weakPasswordReason(password, "du@example.com")).toBeNull();
  });

  it("verändert das Passwort nicht und liefert bei leerem Wert null statt zu werfen", () => {
    expect(weakPasswordReason("")).toBeNull();
    expect(() => weakPasswordReason("   ")).not.toThrow();
  });

  it("liefert zu jedem Grund einen Satz, der den Grund auch nennt", () => {
    expect(weakPasswordMessage("common")).toBe(PASSWORD_COMMON_MESSAGE);
    expect(weakPasswordMessage("personal")).toBe(PASSWORD_PERSONAL_MESSAGE);
    expect(PASSWORD_PERSONAL_MESSAGE).toMatch(/email/);
  });
});

describe("die Passwortlisten selbst", () => {
  it("führen nur kleingeschriebene, bereinigte Einträge", () => {
    for (const entry of [...COMMON_PASSWORDS, ...COMMON_BASE_WORDS]) {
      expect(entry, entry).toBe(entry.trim().toLowerCase());
    }
  });

  it("führen in COMMON_PASSWORDS nur Werte, die die Längenregel überhaupt durchlässt", () => {
    // Anything shorter is rejected by isPasswordLongEnough anyway: such an entry would be dead text that only lengthens the list.
    for (const entry of COMMON_PASSWORDS) {
      expect(entry.length, entry).toBeGreaterThanOrEqual(MIN_PASSWORD_LENGTH);
    }
  });

  it("führen in COMMON_BASE_WORDS nur Buchstaben, denn verglichen wird der Kern ohne Ziffern", () => {
    for (const entry of COMMON_BASE_WORDS) {
      expect(entry, entry).toMatch(/^[a-z]+$/);
    }
  });

  it("sind so klein, dass sie kein Gewicht ins Bundle bringen", () => {
    // A long list in the client bundle costs every visitor bytes for a page they rarely need (reasoning in common-passwords.ts).
    // Whoever really wants to expand it switches on the Supabase check instead.
    expect(COMMON_PASSWORDS.size + COMMON_BASE_WORDS.size).toBeLessThan(400);
  });
});
