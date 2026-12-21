import { NextResponse } from "next/server";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { denied } from "@/server/security/security-log";
import { bearerToken } from "@/server/supabase/bearer";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { requestT } from "@/server/i18n";
import { revokeCliSession } from "@/server/cli-login/session";
import { CLI_PROBLEMS } from "@/server/cli-login/messages";
import { captureError } from "@/shared/lib/observability";
import { recordSecurityEvent } from "@/server/security/security-events";

export const runtime = "nodejs";

// The terminal signs out: ends exactly the session whose access token stands in the header (scope local). The browser session and
// other devices stay. First the auth server checks the token, only then the server reads cli_sessions (revokeCliSession): a
// self-built JWT never reaches the table. Without body: the token in the header is the whole request. The rate limit per address
// only slows abuse. Only a terminal session signs out here, also one above the maximum age: the token of a browser session gets
// 401 as in me, prompts and refresh, and the log names no terminal that never existed.
const RATE_LIMIT = { limit: 30, windowMs: 10 * 60 * 1000 };

export async function POST(req: Request) {
  const m = requestT(req).t.api;

  const rl = await rateLimit(rateLimitKey(req, "cli-logout"), RATE_LIMIT);
  if (!rl.allowed) return rateLimitedProblem(m.tooManyRequests, rl);

  const token = bearerToken(req);
  if (!token) return denied("cli-logout", problem(401, CLI_PROBLEMS.unauthorized, { kind: "unauthorized" }));

  try {
    const result = await revokeCliSession(token, { terminalOnly: true });
    if (result === "unauthorized") return denied("cli-logout", problem(401, CLI_PROBLEMS.unauthorized, { kind: "unauthorized" }));
    if (result === null) return problem(503, CLI_PROBLEMS.unavailable, { kind: "unavailable" });
    await recordSecurityEvent("cli.session_revoked", result.userId, { via: "terminal" });
    return NextResponse.json({ ok: true });
  } catch (err) {
    captureError("cli.logout_failed", err);
    return problem(503, CLI_PROBLEMS.unavailable, { kind: "unavailable" });
  }
}
