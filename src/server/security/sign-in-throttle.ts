import "server-only";

import { createHash } from "node:crypto";
import { logWarning } from "@/shared/lib/observability";
import { reserveCounter } from "@/server/security/reserve-counter";

// The per-address limit does not stop an attacker with many addresses who guesses one account: the account is the key he cannot
// change. This only holds for /api/auth: Supabase Auth's password grant can also be reached directly with the anon key, where only
// its per-IP limit applies (docs/SETUP.md, "Sign-in: lockout per account"). Only failed attempts count, so other people's sign-ins
// with the right password lock nobody out, and a success resets nothing: otherwise every sign-in by the victim would clear the
// counter of an ongoing attack.
//
// A fixed lock with expiry, no growing delay: locked attempts do not count, and after the window the account is free again by
// itself. Whoever keeps the lock up by constant guessing only locks the password: reset and OAuth stay open.
//
// Every attempt reserves its slot BEFORE the call to Supabase (one INCR) instead of reading first and counting afterwards:
// otherwise simultaneous attempts would all pass a check that has not seen any of them yet. An attempt that does not fail on wrong
// credentials gives its slot back.
const MAX_FAILED_SIGN_INS = 10;
const WINDOW_SECONDS = 15 * 60;

/**
 * Hashed so the addresses are not in Redis in plain text. Unsalted: whoever can read Redis and suspects an address can confirm it;
 * the keys live only 15 minutes. Unknown addresses count the same way, so the lock reveals no account.
 */
function throttleKey(email: string): string {
  const digest = createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
  return `auth-failed-sign-ins:${digest}`;
}

export type SignInAttempt = {
  throttled: boolean;
  /** After the call: `failed` means wrong credentials, then the slot stays used, otherwise it goes back. */
  settle: (failed: boolean) => Promise<void>;
};

/** Without Redis or on a Redis error: not locked, the per-address limit still applies (fail open). */
export async function reserveSignInAttempt(email: string): Promise<SignInAttempt> {
  const reservation = await reserveCounter({
    key: throttleKey(email),
    limit: MAX_FAILED_SIGN_INS,
    ttlSeconds: WINDOW_SECONDS,
  });
  if (!reservation) return { throttled: false, settle: async () => {} };
  if (!reservation.allowed) {
    await reservation.release();
    logWarning("auth.sign_in_throttled", { limit: MAX_FAILED_SIGN_INS });
    return { throttled: true, settle: async () => {} };
  }
  return {
    throttled: false,
    settle: async (failed) => {
      if (!failed) await reservation.release();
    },
  };
}
