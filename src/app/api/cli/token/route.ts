import { NextResponse } from "next/server";
import { z } from "@/shared/lib/zod";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { readBody } from "@/server/http/validated-body";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { requestT } from "@/server/i18n";
import { DEVICE_CODE_PATTERN, MIN_POLL_GAP_MS, POLL_INTERVAL_SECONDS } from "@/server/cli-login/codes";
import { claimApprovedRequest, findRequestByDeviceCode, markPolled } from "@/server/cli-login/store";
import { issueCliSession, revokeCliSession } from "@/server/cli-login/session";
import { registerCliSession } from "@/server/cli-login/sessions";
import { recordSecurityEvent } from "@/server/security/security-events";
import { CLI_PROBLEMS } from "@/server/cli-login/messages";
import { captureError } from "@/shared/lib/observability";

export const runtime = "nodejs";

// Step 3: the terminal polls with its device code. Anonymous, the device code (32 bytes of randomness) is the secret. Answers:
//   200 { status: "pending", interval }   not decided yet, ask again after `interval` seconds
//   200 { status: "approved", session }   approved, ONLY ONCE: afterwards the code is used up
//   400 invalid   code unknown, wrongly shaped or already collected (indistinguishable)
//   403 denied    rejected in the browser
//   410 expired   the ten minutes are up
//   429 slow_down the terminal asks faster than `interval`
// The rate limit per address (240 in ten minutes, at five seconds' spacing 120 suffice for one sign-in) only slows abuse; the
// polling pause per code stands in the table (last_polled_at).
const RATE_LIMIT = { limit: 240, windowMs: 10 * 60 * 1000 };

const requestSchema = z.object({ deviceCode: z.string().regex(DEVICE_CODE_PATTERN) });

export async function POST(req: Request) {
  const m = requestT(req).t.api;

  const rl = await rateLimit(rateLimitKey(req, "cli-token"), RATE_LIMIT);
  if (!rl.allowed) return rateLimitedProblem(m.tooManyRequests, rl);

  const read = await readBody(req, m);
  if (read instanceof Response) return read;
  const parsed = requestSchema.safeParse(read.body);
  const invalid = () => problem(400, CLI_PROBLEMS.invalidCode, { kind: "invalid" });
  if (!parsed.success) return invalid();

  try {
    const request = await findRequestByDeviceCode(parsed.data.deviceCode);
    if (!request || request.status === "consumed") return invalid();

    if (new Date(request.expires_at).getTime() <= Date.now()) {
      return problem(410, CLI_PROBLEMS.expired, { kind: "expired" });
    }
    if (request.status === "denied") return problem(403, CLI_PROBLEMS.denied, { kind: "denied" });

    if (request.status === "pending") {
      const last = request.last_polled_at ? new Date(request.last_polled_at).getTime() : 0;
      if (Date.now() - last < MIN_POLL_GAP_MS) {
        return problem(429, CLI_PROBLEMS.slowDown, { kind: "slow_down", interval: POLL_INTERVAL_SECONDS });
      }
      await markPolled(request.id);
      return NextResponse.json(
        { status: "pending", interval: POLL_INTERVAL_SECONDS },
        { headers: { "cache-control": "no-store" } }
      );
    }

    // approved: exactly one call collects (an update that hits only approved), every other one is invalid.
    const claimed = await claimApprovedRequest(request.id);
    if (!claimed) return invalid();
    const { userId, clientName } = claimed;

    const session = await issueCliSession(userId);
    if (!session) {
      // The code is used up, the sign-in must start over: better that than delivering twice.
      captureError("cli.session_issue_failed", new Error("issueCliSession returned null"), { userId });
      return problem(503, CLI_PROBLEMS.sessionFailed, { kind: "session_failed" });
    }
    // Without an entry the session could be neither shown nor revoked, and the chat would reject it: better none then.
    if (!(await registerCliSession(session.access_token, clientName))) {
      await revokeCliSession(session.access_token).catch(() => null);
      captureError("cli.session_register_failed", new Error("registerCliSession returned false"), { userId });
      return problem(503, CLI_PROBLEMS.sessionFailed, { kind: "session_failed" });
    }
    await recordSecurityEvent("cli.session_issued", userId);
    return NextResponse.json({ status: "approved", session }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    captureError("cli.token_failed", err);
    return problem(503, CLI_PROBLEMS.unavailable, { kind: "unavailable" });
  }
}
