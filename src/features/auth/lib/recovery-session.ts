// Does this session come from a password-reset link? The "New password" page asks that before showing the form: whoever merely has
// some session (an unlocked computer, a shared device, a stolen session cookie that scripts can read because createBrowserClient
// must read it) should not set a new password there. GoTrue puts an AMR list (Authentication Methods Reference) into every JWT, and
// that tells the page how the session came about.
//
// The check applies only to this page. Writing happens with `updateUser` directly at Supabase Auth, which any session can call
// itself; the barrier there is the settings "Secure password change" and "Require current password when updating" (docs/SETUP.md,
// "Changing the password", which also says what stays open).
//
// Which AMR a reset link produces depends on the path (source of supabase/auth, internal/api/verify.go, and the browser test
// e2e/password-reset.spec.ts):
//
//   - `{{ .ConfirmationURL }}` (PKCE): GoTrue issues a `code`, the route exchanges it (exchangeCodeForSession). The session carries
//     `recovery`. But the link works ONLY in the browser that requested the reset (code-verifier cookie).
//   - `token_hash` + `type=recovery` (our template, supabase/templates/): the route redeems it with verifyOtp. GoTrue ALWAYS issues
//     this path as `otp`, never as `recovery`. In return the link works on any device, which is the normal case with mail (open the
//     mail on the phone, request the reset on the computer).
//
// Why `otp` is accepted, but only fresh: a session with `otp` comes from clicking a mail link or from the terminal sign-in
// (server/cli-login/session.ts, whose token stays in the terminal); in the browser the app offers only password and OAuth, neither
// magic link nor OTP login. A reset link is used right after the click. So `otp` counts only if it is at most FRESH_OTP_WINDOW_MS
// old: a stolen cookie of a session that came about hours ago via a mail link doesn't open the page. `recovery` counts without age.

/** How long after the click on the link the "New password" page may still load. */
export const FRESH_OTP_WINDOW_MS = 10 * 60 * 1000;

/** The clocks of GoTrue and the server drift a little: an `otp` just in the future is no fraud. */
const CLOCK_SKEW_MS = 60 * 1000;

/**
 * @param amr the JWT's `amr` claim: list of `{ method, timestamp }` (seconds) or, per RFC 8176, of strings.
 * @param now time in milliseconds, for tests only.
 */
export function isRecoverySession(amr: unknown, now: number = Date.now()): boolean {
  if (!Array.isArray(amr)) return false;
  return amr.some((entry: unknown) => {
    // The text form has no time: only `recovery` can be proven there.
    if (typeof entry === "string") return entry === "recovery";
    if (typeof entry !== "object" || entry === null) return false;

    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    if (method === "recovery") return true;
    if (method !== "otp") return false;
    if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return false;

    const age = now - timestamp * 1000;
    return age >= -CLOCK_SKEW_MS && age <= FRESH_OTP_WINDOW_MS;
  });
}
