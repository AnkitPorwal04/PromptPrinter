import { readJson, readProblem } from "@/shared/lib/read-problem";

/**
 * The way of the sign-in pages to POST /api/auth: sign in, sign up, resend confirmation, password reset.
 *
 * The forms don't talk to Supabase themselves: the route redeems the Turnstile token in the same request that performs the action
 * (app/api/auth/route.ts says why exactly this order matters). The call stands in one place so the three forms read an answer the same way.
 */

export type AuthActionRequest =
  | { action: "sign-in"; email: string; password: string }
  | { action: "sign-up"; email: string; password: string; next?: string }
  | { action: "resend"; email: string; next?: string }
  | { action: "reset-password"; email: string };

export type AuthActionResult =
  /** `session` matters only when signing up: false means the confirmation mail is on its way. `mfaRequired`: only when signing in. */
  | { ok: true; session: boolean; mfaRequired?: boolean }
  | { ok: false; message: string; captchaFailed: boolean };

const UNKNOWN_ERROR = "Unknown error. Please try again.";

export async function postAuthAction(
  request: AuthActionRequest,
  turnstileToken: string | null
): Promise<AuthActionResult> {
  let res: Response;
  try {
    res = await fetch("/api/auth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...request, turnstileToken: turnstileToken ?? undefined }),
    });
  } catch {
    // Offline, DNS, broken connection: never a rejected password, hence a text of its own instead of a message from the server.
    return {
      ok: false,
      message: "Can't reach the server. Please check your connection and try again.",
      captchaFailed: false,
    };
  }

  if (!res.ok) {
    const problem = await readProblem(res, UNKNOWN_ERROR);
    return { ok: false, message: problem.message, captchaFailed: problem.kind === "captcha" };
  }

  // The route reports success as JSON with `ok: true`. A 2xx status alone is not enough: a Wi-Fi's sign-in page or a proxy also
  // answers with 200, but with an HTML page, and the action never happened.
  const payload = await readJson<{ ok?: unknown; session?: boolean; mfaRequired?: boolean }>(res);
  if (payload?.ok !== true) return { ok: false, message: UNKNOWN_ERROR, captchaFailed: false };

  // The route names `session` only when signing up. If missing, true applies: for every other action that means "continue".
  return { ok: true, session: payload.session ?? true, mfaRequired: payload.mfaRequired === true };
}
