import { COMMON_BASE_WORDS, COMMON_PASSWORDS } from "@/shared/lib/common-passwords";

// The one place the password rule lives.
//
// It used to be the literal 8 repeated in four places — the signup zod schema,
// the signup input's minLength, the reset form's inline length check, and the
// German text in auth-errors.ts. Four copies of a security parameter, none of
// which knew about the others, so raising it meant finding all four.
//
// WHY 10 AND NOT 8: NIST SP 800-63B is explicit that length beats composition
// rules (no forced symbols/digits here, deliberately) and allows a minimum of
// 8 — but only when it is paired with a check against known-breached passwords.
// That check is Supabase's "Leaked Password Protection" (HaveIBeenPwned), and
// the audit found it DISABLED on this project. Until it is switched on in the
// Supabase dashboard, 10 is the compensating control: it is the cheapest
// meaningful raise that does not push users toward writing passwords down.
//
// This is enforced in the app's own forms. Supabase's server-side
// `password_min_length` is a separate dashboard setting and is the only thing
// binding on a caller who talks to the auth API directly — so this constant
// hardens the product's real signup/reset paths, it is not a substitute for
// that setting or for the breach check.
export const MIN_PASSWORD_LENGTH = 10;

/** The rule as a sentence, so every surface phrases it identically. */
export const PASSWORD_RULE_HINT = `At least ${MIN_PASSWORD_LENGTH} characters`;

/**
 * The rule as a full error sentence, for the forms that report failure inline
 * rather than under the field.
 */
export const PASSWORD_TOO_SHORT_MESSAGE = `The password needs at least ${MIN_PASSWORD_LENGTH} characters.`;

export function isPasswordLongEnough(password: string): boolean {
  return password.length >= MIN_PASSWORD_LENGTH;
}

// Known and obvious passwords
//
// The section above names MIN_PASSWORD_LENGTH = 10 as compensation for Supabase's check against leaked passwords being off. That
// has become a permanent state: the switch belongs to a paid plan (Free here), and our own query at HaveIBeenPwned would have hung
// a third-party service in the sign-in path that would have to be named in the privacy policy. Ten characters don't stop
// "password123", though: that is eleven.
//
// So a second, local hurdle, without a third-party service: a password never leaves the house with it. It catches the obvious
// cases, not all (that would need the real check, Supabase Pro). What it catches:
//   - known whole values and number runs (common-passwords.ts),
//   - a known word with digits/characters at the edges, also as leetspeak ("Password2024!", "P@ssw0rd!!"),
//   - patterns: a character repeated, a sequence (abcdef…, 3456789…), a repeated block,
//   - the password contains the user's own email address.
//
// It is enforced on the server on sign-up (api/auth/route.ts), as immediate feedback in the forms so the once-valid captcha token
// doesn't burn. On reset the check runs in the browser (the input goes straight to Supabase there), so it binds only the app, not
// someone who calls the Supabase API themselves; the same already holds for the minimum length.

export type WeakPasswordReason = "common" | "personal";

export const PASSWORD_COMMON_MESSAGE =
  "This password is too common and easy to guess. Please choose a different one.";
export const PASSWORD_PERSONAL_MESSAGE =
  "The password contains your email address. Please choose a different one.";

export function weakPasswordMessage(reason: WeakPasswordReason): string {
  return reason === "personal" ? PASSWORD_PERSONAL_MESSAGE : PASSWORD_COMMON_MESSAGE;
}

// The usual substitutions of letters by digits and characters.
const LEET: Record<string, string> = {
  "@": "a",
  "4": "a",
  "0": "o",
  "3": "e",
  $: "s",
  "5": "s",
  "7": "t",
  "1": "i",
  "!": "i",
  "|": "l",
};

function undoLeet(text: string): string {
  return [...text].map((char) => LEET[char] ?? char).join("");
}

/** A sequence in which every character is the next (or previous) in the alphabet/number line. */
function isSequence(text: string): boolean {
  if (text.length < 6) return false;
  const steps = new Set<number>();
  for (let i = 1; i < text.length; i++) steps.add(text.charCodeAt(i) - text.charCodeAt(i - 1));
  return steps.size === 1 && (steps.has(1) || steps.has(-1));
}

function isRepetition(text: string): boolean {
  // One character (aaaaaaaaaa) or a short block that repeats (abcabcabc).
  return /^(.{1,6})\1+$/.test(text);
}

/**
 * The name part of the address, without punctuation, and additionally without appended digits: with "kasumbajrami7@…" the 7 is almost
 * always just the counter the provider assigned ("kasumbajrami" was already taken), and the password contains the name, not the counter.
 */
function emailNameParts(email: string | undefined): string[] {
  const local = ((email ?? "").split("@")[0] ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return [...new Set([local, local.replace(/[0-9]+$/, "")])];
}

/** Why this password is too weak, or null if it passes the local check. The length is checked separately by isPasswordLongEnough. */
export function weakPasswordReason(password: string, email?: string): WeakPasswordReason | null {
  const lower = password.toLowerCase();

  if (COMMON_PASSWORDS.has(lower)) return "common";
  if (isRepetition(lower) || isSequence(lower)) return "common";

  // The password's core, two readings:
  //  - without digits and characters at the edges: "Password2024!" and "123password" become "password";
  //  - first cut off the suffix at the back, then resolve leetspeak: "P@ssw0rd!!" and also "$ecret1" become "password" and "secret".
  //    The order is deliberate: digits appended at the back are almost always a suffix, not a letter (from "Password1" shouldn't
  //    come "passwordi"), at the front and in the middle they often stand for a letter.
  const strip = (text: string) => text.replace(/^[^a-z]+|[^a-z]+$/g, "");
  const cores = [strip(lower), strip(undoLeet(lower.replace(/[^a-z]+$/, "")))];
  if (cores.some((core) => core !== "" && COMMON_BASE_WORDS.has(core))) return "common";

  // The own address in the password. Only from four characters in the name part, otherwise "ab@…" would hit every password that contains "ab".
  const alnum = lower.replace(/[^a-z0-9]/g, "");
  if (emailNameParts(email).some((name) => name.length >= 4 && alnum.includes(name))) {
    return "personal";
  }

  return null;
}
