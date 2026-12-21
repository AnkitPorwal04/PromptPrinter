import "server-only";

// Who verifies the Turnstile token of the anonymous auth actions (app/api/auth/route.ts). Default: `/api/auth` itself
// (server/security/turnstile.ts). With AUTH_CAPTCHA_VIA_SUPABASE=true the route passes the token on to Supabase Auth as
// `options.captchaToken` and does not verify it itself, because a token can only be redeemed once: two verifiers would break
// every attempt. Then the CAPTCHA also applies to the direct path to Supabase Auth with the anon key, which the route bypasses.
//
// The switch alone weakens the check: without CAPTCHA in the Supabase dashboard nobody checks then. So the dashboard first,
// then the switch (docs/SETUP.md, "Sign-in: lockout per account").

/** Does Supabase Auth verify the Turnstile token instead of `/api/auth`? Only the value "true" switches. */
export function captchaViaSupabase(): boolean {
  return process.env.AUTH_CAPTCHA_VIA_SUPABASE === "true";
}

/** Does Supabase Auth reject the request because of the CAPTCHA (code `captcha_failed`, older versions only in the text)? */
export function isSupabaseCaptchaError(error: { message?: string; code?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "captcha_failed" || /captcha/i.test(error.message ?? "");
}
