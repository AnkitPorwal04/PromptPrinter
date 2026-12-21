import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { z } from "@/shared/lib/zod";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { readValidatedBody } from "@/server/http/validated-body";
import { rateLimit, rateLimitKey, rateLimitKeyPerAddress } from "@/server/security/rate-limit";
import { createAdminClient } from "@/server/supabase/admin";
import { hasVerifiedFactor, lacksSecondFactor } from "@/server/supabase/assurance";
import { signedInRecently } from "@/features/auth/lib/fresh-sign-in";
import { createClient } from "@/server/supabase/server";
import {
  countRecoveryCodes,
  deleteRecoveryCodes,
  redeemRecoveryCode,
  replaceRecoveryCodes,
} from "@/server/security/recovery-codes";
import { recordSecurityEvent } from "@/server/security/security-events";
import { denied, logSecurityEvent } from "@/server/security/security-log";
import { requestT } from "@/server/i18n";
import type { Messages } from "@/shared/i18n/messages/de";
import { captureError } from "@/shared/lib/observability";

export const runtime = "nodejs";

// The second factor (TOTP via Supabase Auth): set up, prove, switch off, and the way back without a device. All on the server
// instead of in the browser, so the rate limit and the log aren't bypassed and the recovery codes never come into being in the
// browser. The server client writes the session into the cookies, they ride along with this answer. Only with the cookie, never
// with bearer: a terminal doesn't manage a second factor. Behind the proxy's origin check.
// Ten attempts in ten minutes per account and connection, for the six-digit codes and separately for the recovery codes.
// Deliberately no limit per account across all connections: whoever knows the password would drain it from a few addresses and lock
// the owner out of the app until only the way back remained, which switches the factor off. It would bring little against trying
// out, because Supabase Auth also accepts codes directly and limits only per IP there (15 per minute, docs/SETUP.md, "Second
// factor"); the limit here is tighter.
const CODE_LIMIT = { limit: 10, windowMs: 10 * 60 * 1000 };
const RECOVER_LIMIT = { limit: 10, windowMs: 10 * 60 * 1000 };
const ENROLL_LIMIT = { limit: 20, windowMs: 60 * 60 * 1000 };
const STATUS_LIMIT = { limit: 120, windowMs: 60 * 60 * 1000 };

const codeField = z.string().trim().regex(/^\d{6}$/);

const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("enroll") }),
  z.object({ action: z.literal("activate"), factorId: z.string().uuid(), code: codeField }),
  z.object({ action: z.literal("verify"), code: codeField }),
  z.object({ action: z.literal("recover"), recoveryCode: z.string().max(64) }),
  z.object({ action: z.literal("renew-codes"), code: codeField }),
  z.object({ action: z.literal("disable"), code: codeField }),
]);

type Client = Awaited<ReturnType<typeof createClient>>;
type MfaRequest = z.infer<typeof requestSchema>;
type Context = { supabase: Client; user: User; m: Messages["api"] };

const NO_STORE = { headers: { "cache-control": "no-store" } };

/** This account's confirmed TOTP factor. The app creates no more than one. */
const totpFactorId = (user: User) =>
  user.factors?.find((factor) => factor.status === "verified" && factor.factor_type === "totp")?.id ?? null;

/** The action's limit: setting up per account, everything with a code per account and connection. */
function limitFor(req: Request, action: MfaRequest["action"], userId: string) {
  if (action === "enroll") return rateLimit(rateLimitKey(req, "mfa-enroll", userId), ENROLL_LIMIT);
  if (action === "recover") return rateLimit(rateLimitKeyPerAddress(req, "mfa-recover", userId), RECOVER_LIMIT);
  return rateLimit(rateLimitKeyPerAddress(req, "mfa-code", userId), CODE_LIMIT);
}

/** Checks the code: `"ok"` lifts the session to AAL2, `"rejected"` is a wrong code, `"failed"` an outage. */
async function checkCode(supabase: Client, factorId: string, code: string): Promise<"ok" | "rejected" | "failed"> {
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (!error) return "ok";
  const status = error.status ?? 0;
  return status >= 400 && status < 500 && status !== 429 ? "rejected" : "failed";
}

/** Checks the code of a confirmed factor, or returns the rejection as an answer. */
async function requireCode({ supabase, user, m }: Context, code: string): Promise<{ factorId: string } | Response> {
  const factorId = totpFactorId(user);
  if (!factorId) return problem(400, m.mfaNotEnabled, { kind: "not_enabled" });
  const result = await checkCode(supabase, factorId, code);
  if (result === "ok") return { factorId };
  if (result === "rejected") {
    logSecurityEvent("mfa.verify_failed", { userId: user.id });
    return problem(400, m.mfaCodeInvalid, { kind: "invalid_code" });
  }
  captureError("mfa.verify_unavailable", new Error("challengeAndVerify failed"), { userId: user.id });
  return problem(503, m.mfaUnavailable, { kind: "unavailable" });
}

export async function GET(req: Request) {
  const m = requestT(req).t.api;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return denied("mfa", problem(401, m.signInRequired));

  const rl = await rateLimit(rateLimitKey(req, "mfa-status", user.id), STATUS_LIMIT);
  if (!rl.allowed) return rateLimitedProblem(m.tooManyRequests, rl);

  const enabled = hasVerifiedFactor(user);
  const needsVerification = await lacksSecondFactor(supabase, user);
  let recoveryCodesLeft: number | null = null;
  if (enabled && !needsVerification) {
    try {
      recoveryCodesLeft = await countRecoveryCodes(user.id);
    } catch (err) {
      captureError("mfa.recovery_count_failed", err, { userId: user.id });
    }
  }
  return NextResponse.json({ enabled, needsVerification, recoveryCodesLeft }, NO_STORE);
}

export async function POST(req: Request) {
  const m = requestT(req).t.api;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return denied("mfa", problem(401, m.signInRequired));

  const input = await readValidatedBody(req, requestSchema, m);
  if (input instanceof Response) return input;
  const request = input.data;

  const limited = await limitFor(req, request.action, user.id);
  if (!limited.allowed) return rateLimitedProblem(m.tooManyRequests, limited);

  try {
    return await run(request, { supabase, user, m });
  } catch (err) {
    captureError("mfa.action_failed", err, { userId: user.id, action: request.action });
    return problem(503, m.mfaUnavailable, { kind: "unavailable" });
  }
}

function run(request: MfaRequest, context: Context): Promise<Response> {
  switch (request.action) {
    case "enroll":
      return enroll(context);
    case "activate":
      return activate(context, request.factorId, request.code);
    case "verify":
      return verify(context, request.code);
    case "recover":
      return recover(context, request.recoveryCode);
    case "renew-codes":
      return renewCodes(context, request.code);
    case "disable":
      return disable(context, request.code);
  }
}

async function enroll({ supabase, user, m }: Context): Promise<Response> {
  if (hasVerifiedFactor(user)) return problem(400, m.mfaAlreadyEnabled, { kind: "already_enabled" });

  // Only after a fresh sign-in: whoever steals a session cookie shouldn't be able to slip the owner a factor of their own and thereby
  // lock them out. A stranger can confirm the code of their own app at any time, after all.
  const { data: claims } = await supabase.auth.getClaims();
  if (!signedInRecently(claims?.claims.amr)) {
    return denied("mfa", problem(403, m.mfaReauthRequired, { code: "reauth_required" }), { userId: user.id });
  }

  // An abandoned attempt leaves an unconfirmed factor, and Supabase Auth rejects two with the same name.
  for (const factor of user.factors ?? []) {
    if (factor.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: factor.id });
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    issuer: "PromptPrinter",
    friendlyName: "PromptPrinter",
  });
  if (error || data.type !== "totp") {
    captureError("mfa.enroll_failed", error ?? new Error("unexpected factor type"), { userId: user.id });
    return problem(503, m.mfaUnavailable, { kind: "unavailable" });
  }
  return NextResponse.json({ factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret }, NO_STORE);
}

async function activate({ supabase, user, m }: Context, factorId: string, code: string): Promise<Response> {
  // Only a still unconfirmed factor is activated: otherwise a code of the active factor would silently replace all recovery codes,
  // without the way through renew-codes and its log.
  if (hasVerifiedFactor(user)) return problem(400, m.mfaAlreadyEnabled, { kind: "already_enabled" });
  const result = await checkCode(supabase, factorId, code);
  if (result === "rejected") {
    logSecurityEvent("mfa.verify_failed", { userId: user.id });
    return problem(400, m.mfaCodeInvalid, { kind: "invalid_code" });
  }
  if (result === "failed") {
    captureError("mfa.activate_unavailable", new Error("challengeAndVerify failed"), { userId: user.id });
    return problem(503, m.mfaUnavailable, { kind: "unavailable" });
  }
  await recordSecurityEvent("mfa.enabled", user.id);

  // The factor is active now. If only the codes fail, they can be generated again in the settings: the user is told.
  try {
    return NextResponse.json({ recoveryCodes: await replaceRecoveryCodes(user.id) }, NO_STORE);
  } catch (err) {
    captureError("mfa.recovery_codes_failed", err, { userId: user.id });
    return NextResponse.json({ recoveryCodes: null }, NO_STORE);
  }
}

async function verify(context: Context, code: string): Promise<Response> {
  const checked = await requireCode(context, code);
  if (checked instanceof Response) return checked;
  logSecurityEvent("mfa.verified", { userId: context.user.id });
  return NextResponse.json({ ok: true });
}

/**
 * The way back without a device: a recovery code switches the second factor off, after which the user sets it up anew. Requires a
 * session, so the password or the OAuth provider: the code replaces the device, not the sign-in. If removal fails after redeeming,
 * this one code is used up, the others stay valid.
 */
async function recover({ user, m }: Context, recoveryCode: string): Promise<Response> {
  if (!hasVerifiedFactor(user)) return problem(400, m.mfaNotEnabled, { kind: "not_enabled" });
  if (!(await redeemRecoveryCode(user.id, recoveryCode))) {
    logSecurityEvent("mfa.recovery_failed", { userId: user.id });
    return problem(400, m.mfaRecoveryInvalid, { kind: "invalid_recovery_code" });
  }

  const admin = createAdminClient();
  for (const factor of user.factors ?? []) {
    const { error } = await admin.auth.admin.mfa.deleteFactor({ id: factor.id, userId: user.id });
    if (error) throw error;
  }
  await dropRecoveryCodes(user.id);
  await recordSecurityEvent("mfa.recovery_used", user.id);
  return NextResponse.json({ ok: true });
}

/**
 * The factor is already removed by then: if only deleting the remaining codes fails, the action counts anyway. The codes of an
 * account without a factor switch nothing off any more, and on the next setup replaceRecoveryCodes replaces them.
 */
async function dropRecoveryCodes(userId: string): Promise<void> {
  try {
    await deleteRecoveryCodes(userId);
  } catch (err) {
    captureError("mfa.recovery_codes_delete_failed", err, { userId });
  }
}

async function renewCodes(context: Context, code: string): Promise<Response> {
  const checked = await requireCode(context, code);
  if (checked instanceof Response) return checked;
  const recoveryCodes = await replaceRecoveryCodes(context.user.id);
  await recordSecurityEvent("mfa.recovery_codes_renewed", context.user.id);
  return NextResponse.json({ recoveryCodes }, NO_STORE);
}

// Switching off requires the code, not just an AAL2 session: the session cookie is readable for scripts, and whoever steals it
// shouldn't be able to switch the protection off. Whoever no longer has the device takes the way back above.
async function disable(context: Context, code: string): Promise<Response> {
  const { supabase, user, m } = context;
  const checked = await requireCode(context, code);
  if (checked instanceof Response) return checked;

  const { error } = await supabase.auth.mfa.unenroll({ factorId: checked.factorId });
  if (error) {
    captureError("mfa.disable_failed", error, { userId: user.id });
    return problem(503, m.mfaUnavailable, { kind: "unavailable" });
  }
  await dropRecoveryCodes(user.id);
  await recordSecurityEvent("mfa.disabled", user.id);
  return NextResponse.json({ ok: true });
}
