// Has the person only just signed in? (#132)
//
// `DELETE /api/account` irrevocably deletes the account with chats, projects, files and keys. The server otherwise only checks
// getUser(): "any valid session". The session cookie is deliberately not httpOnly (createBrowserClient must read it, see
// recovery-session.ts and server/supabase/cookie-options.ts). A read-out cookie, an unlocked computer or a shared device is thus
// enough to destroy all of a user's data for good, and the rate limit (5 an hour) doesn't help, a single call is enough.
//
// As with the "New password" page (recovery-session.ts), GoTrue puts an AMR list into every JWT, entries `{ method, timestamp }`
// (seconds). An entry's `timestamp` is the time of the last sign-in by exactly that method (password, OAuth, mail link). A session
// that came into being days ago and was only renewed carries an old date there; whoever wants to delete the account signs in again
// first.
//
// `token_refresh` doesn't count: when renewing the access token (hourly) GoTrue appends a `token_refresh` entry with the time of
// renewal. It proves no sign-in, only that the session is alive. If it counted, every session would be "fresh" for half an hour on
// average and the check would do nothing.

/** How long after signing in the account may still be deleted. */
export const FRESH_SIGN_IN_WINDOW_MS = 10 * 60 * 1000;

/** The clocks of GoTrue and the server drift a little: a time just in the future is no fraud. */
const CLOCK_SKEW_MS = 60 * 1000;

const NOT_A_SIGN_IN = new Set(["token_refresh"]);

/**
 * @param amr the JWT's `amr` claim: list of `{ method, timestamp }` (seconds). The text form per RFC 8176 has no time and does not
 *   count as fresh.
 * @param now time in milliseconds, for tests only.
 */
export function signedInRecently(amr: unknown, now: number = Date.now()): boolean {
  if (!Array.isArray(amr)) return false;
  return amr.some((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return false;
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    if (typeof method !== "string" || NOT_A_SIGN_IN.has(method)) return false;
    if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return false;

    const age = now - timestamp * 1000;
    return age >= -CLOCK_SKEW_MS && age <= FRESH_SIGN_IN_WINDOW_MS;
  });
}
