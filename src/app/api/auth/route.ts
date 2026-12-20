import { NextResponse } from "next/server";
import { z } from "@/shared/lib/zod";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { readValidatedBody } from "@/server/http/validated-body";
import { messagesFor } from "@/server/i18n";
import { createClient } from "@/server/supabase/server";
import { hasVerifiedFactor } from "@/server/supabase/assurance";
import { rateLimit, rateLimitKey, clientIp } from "@/server/security/rate-limit";
import { reserveSignInAttempt } from "@/server/security/sign-in-throttle";
import { verifyTurnstileToken, MAX_TURNSTILE_TOKEN_CHARS } from "@/server/security/turnstile";
import { captchaViaSupabase, isSupabaseCaptchaError } from "@/server/security/auth-captcha";
import {
  isInvalidCredentialsError,
  isMailCooldownError,
  translateAuthError,
  UNKNOWN_AUTH_ERROR,
} from "@/shared/lib/auth-errors";
import { siteUrl, safeNextPath } from "@/shared/lib/site-url";
import { MIN_PASSWORD_LENGTH, weakPasswordMessage, weakPasswordReason } from "@/shared/lib/password";
import { logWarning } from "@/shared/lib/observability";
import { logSecurityEvent } from "@/server/security/security-log";

export const runtime = "nodejs";

/**
 * The four auth actions a signed-out visitor can trigger, behind one Turnstile
 * check.
 *
 * These used to run straight from the browser against Supabase, carrying the
 * Turnstile token as `captchaToken` — where nobody looked at it (the full story
 * is in server/security/turnstile.ts). Verifying in the browser instead would have been
 * theatre: a client-side "check first, then call Supabase" is advice, not a
 * gate, since the caller decides whether to follow it. Moving the Supabase call
 * behind this route is what makes the check unavoidable, because the token and
 * the action it authorises are now redeemed in the same server request.
 *
 * One route with an `action` discriminant rather than four sibling routes, and
 * deliberately so: the captcha gate then exists in exactly ONE place, before
 * the switch. A fifth anonymous auth action added later cannot forget it.
 *
 * OAuth (oauth-buttons.tsx) stays client-side. It never had a captcha — the
 * flow leaves for Google/GitHub immediately and they run their own bot
 * defences — and routing a redirect handshake through here would buy nothing.
 */

// Bounds, not policy: Supabase remains the authority on what a valid
// credential is. The one exception is the signup minimum, which the signup
// FORM already enforces (MIN_PASSWORD_LENGTH, Security-Audit finding M-5) and
// which would otherwise be client-only now that the form no longer talks to
// Supabase itself.
const emailField = z.string().trim().email().max(254);
const passwordField = z.string().min(1).max(256);
const nextField = z.string().max(512).optional();
const tokenField = z.string().max(MAX_TURNSTILE_TOKEN_CHARS).optional();

const requestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("sign-in"),
    email: emailField,
    password: passwordField,
    turnstileToken: tokenField,
  }),
  z.object({
    action: z.literal("sign-up"),
    email: emailField,
    password: z.string().min(MIN_PASSWORD_LENGTH).max(256),
    next: nextField,
    turnstileToken: tokenField,
  }),
  z.object({
    action: z.literal("resend"),
    email: emailField,
    next: nextField,
    turnstileToken: tokenField,
  }),
  z.object({
    action: z.literal("reset-password"),
    email: emailField,
    turnstileToken: tokenField,
  }),
]);

/**
 * Anonymous by definition, so there is no session check to put first. The rate
 * limit takes that slot instead: it is the cheap gate that runs before the body
 * is read, keeping the ordering principle behind Security-Audit finding H-3
 * (never parse an unbounded payload for an unauthenticated caller) intact on a
 * route that has no user to authenticate.
 *
 * 30 per 10 minutes per IP covers a person mistyping a password, retrying, then
 * requesting a reset, with room for several people behind one NAT — while still
 * bounding credential stuffing from a single address well below what Supabase's
 * own per-IP auth limits would allow through.
 */
const RATE_LIMIT = { limit: 30, windowMs: 10 * 60 * 1000 };

// Länger als ein gewöhnlicher Mailversand über SMTP. Nicht gegen den echten Versand gemessen.
const MAIL_ACTION_MIN_MS = 1500;

type AuthRequest = z.infer<typeof requestSchema>;

const captchaRejected = () =>
  problem(403, "The human check failed. Please reload the page and try again.", {
    kind: "captcha",
  });

export async function POST(req: Request) {
  const input = await readAuthRequest(req);
  if (input instanceof Response) return input;

  // ── The gate. Everything below this line is reached only by a redeemed token. Mit AUTH_CAPTCHA_VIA_SUPABASE löst
  // Supabase Auth das Token ein (server/security/auth-captcha.ts), jede Aktion unten gibt es dann mit.
  const viaSupabase = captchaViaSupabase();
  if (!viaSupabase) {
    const verdict = await verifyTurnstileToken(input.turnstileToken, clientIp(req));
    if (!verdict.ok) {
      // No email in the log line: this fires on ordinary human retries too (an
      // expired token, a resubmitted form), so it must not become a record of who
      // tried to sign in and when.
      logWarning("turnstile.rejected", { action: input.action, reason: verdict.reason });
      return captchaRejected();
    }
  }

  const supabase = await createClient();

  return runAuthAction(input, supabase, viaSupabase ? input.turnstileToken : undefined);
}

/** Supabase hat das weitergereichte Token abgelehnt: dieselbe Antwort wie bei der eigenen Prüfung. */
function rejectedBySupabase(error: { message?: string; code?: string } | null, action: AuthRequest["action"]): boolean {
  if (!captchaViaSupabase() || !isSupabaseCaptchaError(error)) return false;
  logWarning("turnstile.rejected", { action, reason: "supabase" });
  return true;
}

async function readAuthRequest(req: Request): Promise<AuthRequest | Response> {
  const rl = await rateLimit(rateLimitKey(req, "auth"), RATE_LIMIT);
  if (!rl.allowed) return rateLimitedProblem("Too many attempts, please wait a moment and try again.", rl);

  // Die Anmeldeseiten sind englisch, ohne Sprachwahl, also auch ihre Fehler.
  const input = await readValidatedBody(req, requestSchema, messagesFor("en").api);
  return input instanceof Response ? input : input.data;
}

type AuthClient = Awaited<ReturnType<typeof createClient>>;

// Supabase's own message, translated here rather than passed through raw
// (Security-Audit finding M-1). These are 400s across the board on purpose:
// the client only ever renders `detail`, and mapping GoTrue's mix of
// credential, validation and throttling failures onto distinct statuses would
// invent a contract nothing reads.
const authFailure = (message: string, action: AuthRequest["action"]) => {
  const detail = translateAuthError(message);
  // Der Wortlaut bleibt im Log, der Besucher sieht ihn nicht. Unbekannt heisst: hier fehlt vielleicht eine Übersetzung.
  // GoTrue nennt in manchen Meldungen die Adresse, und die gehört nicht ins Log.
  if (detail === UNKNOWN_AUTH_ERROR) {
    logWarning("auth.unknown_error", { action, message: message.replace(/\S+@\S+/g, "[adresse]") });
  }
  return problem(400, detail, { kind: "auth" });
};

/** `captchaToken` nur, wenn Supabase Auth das CAPTCHA prüft; sonst ist das Token hier schon eingelöst. */
function runAuthAction(input: AuthRequest, supabase: AuthClient, captchaToken: string | undefined): Promise<Response> {
  switch (input.action) {
    case "sign-in":
      return signIn(input, supabase, captchaToken);
    case "sign-up":
      return signUp(input, supabase, captchaToken);
    case "resend":
      return resendConfirmation(input, supabase, captchaToken);
    case "reset-password":
      return resetPassword(input, supabase, captchaToken);
  }
}

async function signIn(
  input: Extract<AuthRequest, { action: "sign-in" }>,
  supabase: AuthClient,
  captchaToken: string | undefined
): Promise<Response> {
  // Auch das richtige Passwort prallt ab, sonst wäre die Sperre ein Orakel. Der Text sagt nichts über das
  // Konto: unbekannte Adressen zählen genauso (server/security/sign-in-throttle.ts).
  const attempt = await reserveSignInAttempt(input.email);
  if (attempt.throttled) {
    logSecurityEvent("auth.sign_in_failed", { reason: "throttled" });
    return problem(429, "Too many attempts, please wait a moment and try again.");
  }
  let result: Awaited<ReturnType<AuthClient["auth"]["signInWithPassword"]>>;
  try {
    result = await supabase.auth.signInWithPassword({
      email: input.email,
      password: input.password,
      options: { captchaToken },
    });
  } catch (err) {
    await attempt.settle(false);
    throw err;
  }
  const { data, error } = result;
  const invalid = error ? isInvalidCredentialsError(error.message) : false;
  await attempt.settle(invalid);
  if (rejectedBySupabase(error, input.action)) return captchaRejected();
  if (error) {
    // Ohne Adresse: ein Fehlversuch nennt kein Konto, auch nicht im Log.
    logSecurityEvent("auth.sign_in_failed", { reason: invalid ? "invalid_credentials" : "other" });
    return authFailure(error.message, input.action);
  }
  logSecurityEvent("auth.sign_in_succeeded", { userId: data?.user?.id ?? null });
  // The session cookies were written by the server client on the way
  // through (server/supabase/server.ts), so they ride out on this response.
  // Mit zweitem Faktor geht das Formular gleich zum nächsten Schritt; die Schranke selbst ist der Proxy.
  return NextResponse.json(data?.user && hasVerifiedFactor(data.user) ? { ok: true, mfaRequired: true } : { ok: true });
}

async function signUp(
  input: Extract<AuthRequest, { action: "sign-up" }>,
  supabase: AuthClient,
  captchaToken: string | undefined
): Promise<Response> {
  // Bewusst offen: mit "Confirm email" aus (Entscheid, docs/SETUP.md, "Auth emails") antwortet GoTrue für eine
  // vergebene Adresse mit "User already registered", und die Seite sagt es. Das zeigt, ob eine Adresse ein Konto
  // hat. Verbergen ginge hier nicht: eine neue Adresse bekommt sofort eine Sitzung, eine vergebene nie.
  // Bekannte und naheliegende Passwörter (password.ts, Betriebs-Audit
  // 04.10.2026): Supabases Prüfung gegen geleakte Passwörter ist auf dem
  // Free-Tarif aus, die Länge allein hält "password123" nicht auf. Hier, nicht
  // nur im Formular, weil das Formular ein Rat ist und diese Route die
  // Schranke: wer sie direkt aufruft, kommt an der Prüfung nicht vorbei. Der
  // Fehler trägt `kind`, damit die Oberfläche ihn von einem Supabase-Fehler
  // unterscheiden kann.
  const weak = weakPasswordReason(input.password, input.email);
  if (weak) {
    logSecurityEvent("auth.sign_up_failed", { reason: "weak_password" });
    return problem(400, weakPasswordMessage(weak), { kind: "weak-password", reason: weak });
  }

  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: { emailRedirectTo: callbackUrl(input.next), captchaToken },
  });
  if (rejectedBySupabase(error, input.action)) return captchaRejected();
  if (error) {
    logSecurityEvent("auth.sign_up_failed", { reason: "rejected" });
    return authFailure(error.message, input.action);
  }
  logSecurityEvent("auth.sign_up_succeeded", { userId: data.user?.id ?? null, session: Boolean(data.session) });
  // No session means email confirmation is switched on and the form has to
  // show its "check your inbox" state instead of celebrating.
  return NextResponse.json({ ok: true, session: Boolean(data.session) });
}

async function resendConfirmation(
  input: Extract<AuthRequest, { action: "resend" }>,
  supabase: AuthClient,
  captchaToken: string | undefined
): Promise<Response> {
  const { error } = await atLeast(
    MAIL_ACTION_MIN_MS,
    supabase.auth.resend({
      type: "signup",
      email: input.email,
      options: { emailRedirectTo: callbackUrl(input.next), captchaToken },
    })
  );
  // Das CAPTCHA prüft Supabase vor jedem Blick auf das Konto, die Absage verrät also keins.
  if (rejectedBySupabase(error, input.action)) return captchaRejected();
  // Der Mail-Cooldown gilt nur für bestehende Konten, seine Meldung verriete also das Konto (siehe unten).
  if (error && !isMailCooldownError(error.message)) return authFailure(error.message, input.action);
  logSecurityEvent("auth.confirmation_resent");
  return NextResponse.json({ ok: true });
}

async function resetPassword(
  input: Extract<AuthRequest, { action: "reset-password" }>,
  supabase: AuthClient,
  captchaToken: string | undefined
): Promise<Response> {
  // Immer dieselbe Antwort, jeder Fehler eingeschlossen: sie darf nie verraten, ob die Adresse ein Konto hat.
  // Auch der Mail-Cooldown nicht, denn GoTrue drosselt nur bestehende Konten, zwei Anfragen in Folge zeigten
  // den Unterschied sonst. Der Preis: eine zweite Anforderung innerhalb einer Minute sieht aus wie Erfolg,
  // die Mail der ersten ist aber unterwegs, und die Seite nennt die Wartezeit. Die Mindestdauer deckt den
  // Unterschied in der Laufzeit, denn nur für ein bestehendes Konto wartet GoTrue auf den Mailversand.
  // Einzige Ausnahme: ein abgelehntes CAPTCHA. Supabase prüft es vor dem Konto, die Absage verrät also keins.
  const { error } = await atLeast(
    MAIL_ACTION_MIN_MS,
    supabase.auth.resetPasswordForEmail(input.email, {
      redirectTo: siteUrl("/auth/callback?next=/reset-password/update"),
      captchaToken,
    })
  );
  if (rejectedBySupabase(error, input.action)) return captchaRejected();
  logSecurityEvent("auth.password_reset_requested");
  return NextResponse.json({ ok: true });
}

/** Wartet auf `work`, aber mindestens `ms`, damit die Dauer nichts über das Ergebnis sagt. */
async function atLeast<T>(ms: number, work: Promise<T>): Promise<T> {
  const [result] = await Promise.all([work, new Promise((resolve) => setTimeout(resolve, ms))]);
  return result;
}

/**
 * `redirectTo` für Supabase. Die Vorlagen in supabase/templates/ bauen ihren Link aus der Site-URL und übergehen es;
 * eine Vorlage im Dashboard, die `.RedirectTo` nutzt, braucht es. `next` kommt vom Browser und wird deshalb hier noch
 * einmal geprüft.
 */
function callbackUrl(next: string | undefined): string {
  const safe = safeNextPath(next ?? null);
  return siteUrl(`/auth/callback?next=${encodeURIComponent(safe)}`);
}
