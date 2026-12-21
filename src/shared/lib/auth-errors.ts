import { PASSWORD_RULE_HINT } from "@/shared/lib/password";

// GoTrue throttles mail sending per address (60s between two requests) and does NOT report that with the words "rate limit" but as
// a form of its own, unnamed: "For security purposes, you can only request this after 51 seconds." That would pass through
// translateAuthError unrecognised and appear in GoTrue's raw wording instead of as a sentence of our own.
const MAIL_COOLDOWN_PATTERN = /only request this after (\d+) seconds?/i;

/** True for GoTrue's mail-sending throttle, in either of its two forms. */
export function isMailCooldownError(message: string): boolean {
  return message.toLowerCase().includes("rate limit") || MAIL_COOLDOWN_PATTERN.test(message);
}

/**
 * Translates GoTrue's cooldown message, with the named wait time if it can be extracted (the number of seconds is only in the "only
 * request this after N seconds" sentence, not in the plain "rate limit" form).
 */
export function mailCooldownMessage(message: string): string {
  const match = message.match(MAIL_COOLDOWN_PATTERN);
  // `seconds ? ... : ...` would let a (theoretical) "after 0 seconds" message fall through as falsy and show the generic message
  // instead of "0 more seconds".
  const seconds = match ? Number(match[1]) : null;
  return seconds !== null
    ? `Please wait ${seconds} more seconds before you request another email.`
    : "Too many attempts, please wait a moment.";
}

/** Wrong credentials: the one failure that counts against the account (server/security/sign-in-throttle.ts). */
export function isInvalidCredentialsError(message: string): boolean {
  return message.toLowerCase().includes("invalid login credentials");
}

/** For everything not listed below: foreign wording stays with the server, it may name internals. */
export const UNKNOWN_AUTH_ERROR = "That didn't work just now, please try again.";

// Maps raw Supabase auth error messages to friendly English copy. Shared by the
// styled login experience and the signup form so the wording stays consistent.
export function translateAuthError(message: string): string {
  const m = message.toLowerCase();
  if (isInvalidCredentialsError(message)) return "Wrong email or password";
  if (m.includes("email not confirmed"))
    return "Email not confirmed yet, please check your inbox";
  if (m.includes("user already registered"))
    return "This email is already registered, please sign in";
  if (m.includes("email address") && m.includes("invalid"))
    return "This email address isn't accepted";
  if (m.includes("password should be")) return `Password too weak (${PASSWORD_RULE_HINT.toLowerCase()})`;
  if (isMailCooldownError(message)) return mailCooldownMessage(message);
  return UNKNOWN_AUTH_ERROR;
}
