import { NextResponse } from "next/server";
import { z } from "@/shared/lib/zod";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { readValidatedBody } from "@/server/http/validated-body";
import { isSameOrigin } from "@/server/http/same-origin";
import { createClient } from "@/server/supabase/server";
import { lacksSecondFactor } from "@/server/supabase/assurance";
import { clientIp, rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { requestT } from "@/server/i18n";
import { decideRequest, findPendingRequest } from "@/server/cli-login/store";
import { CLI_SESSION_MAX_AGE_MS } from "@/server/cli-login/sessions";
import { recordSecurityEvent } from "@/server/security/security-events";
import { normalizeUserCode } from "@/shared/lib/cli-user-code";
import { captureError } from "@/shared/lib/observability";
import { denied } from "@/server/security/security-log";

export const runtime = "nodejs";

// Step 2 of signing in by device code: the human confirms in the browser, signed in, the code of their terminal. Three actions on
// one route: `lookup` shows WHAT would be confirmed (device name, time, address, approximate place, program), `approve` and `deny` decide.
// Deliberately only with the cookie, never with bearer (createClient, without the chat's bearer way): a terminal that is already
// signed in may not approve another device with its token. Because a cookie POST can be triggered from any page, the origin check
// comes before everything else (second line next to sameSite=lax). The rate limit per user (10 per minute) keeps trying out user
// codes (about 38 bits) with ten minutes of validity far below any chance of a hit; it counts every request, also a failed attempt
// and the preview.
const RATE_LIMIT = { limit: 10, windowMs: 60 * 1000 };

const requestSchema = z.object({
  userCode: z.string().max(32),
  action: z.enum(["lookup", "approve", "deny"]),
});

export async function POST(req: Request) {
  const { t } = requestT(req);
  const m = t.api;
  const c = t.cliLogin;

  if (!isSameOrigin(req)) return denied("cli-approve", problem(403, c.errors.foreignOrigin, { kind: "origin" }));

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return denied("cli-approve", problem(401, m.signInRequired));

  const rl = await rateLimit(rateLimitKey(req, "cli-approve", user.id), RATE_LIMIT);
  if (!rl.allowed) return rateLimitedProblem(m.tooManyRequests, rl);

  const input = await readValidatedBody(req, requestSchema, m);
  if (input instanceof Response) return input;

  // Wrong shape, unknown, expired and already decided code give the same answer: whoever tries out codes learns nothing about the
  // state of someone else's request.
  const notFound = () => denied("cli-approve", problem(404, c.errors.notFound, { kind: "not_found" }), { userId: user.id });
  const userCode = normalizeUserCode(input.data.userCode);
  if (!userCode) return notFound();

  try {
    if (input.data.action === "lookup") {
      const pending = await findPendingRequest(userCode);
      if (!pending) return notFound();
      return NextResponse.json({
        ...pending,
        // Equal doesn't mean safe, different doesn't mean foreign: the page only says that it stands out.
        sameAddress: pending.ip === null ? null : pending.ip === clientIp(req),
        maxAgeDays: CLI_SESSION_MAX_AGE_MS / (24 * 60 * 60 * 1000),
      });
    }

    // Approving a terminal requires proof if a factor is set up. Denying and looking up give nothing away.
    if (input.data.action === "approve" && (await lacksSecondFactor(supabase, user))) {
      return denied("cli-approve", problem(403, m.secondFactorRequired, { code: "aal2_required" }), { userId: user.id });
    }

    const decision = input.data.action === "approve" ? "approved" : "denied";
    if (!(await decideRequest(userCode, user.id, decision))) return notFound();
    await recordSecurityEvent(decision === "approved" ? "cli.login_approved" : "cli.login_denied", user.id);
    return NextResponse.json({ ok: true, status: decision });
  } catch (err) {
    captureError("cli.approve_failed", err, { userId: user.id });
    return problem(503, c.errors.unavailable, { kind: "unavailable" });
  }
}
