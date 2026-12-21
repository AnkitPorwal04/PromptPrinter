import { NextResponse } from "next/server";
import { z } from "@/shared/lib/zod";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { denied } from "@/server/security/security-log";
import { readValidatedBody } from "@/server/http/validated-body";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { requestT } from "@/server/i18n";
import { refreshCliSession } from "@/server/cli-login/session";
import { checkCliSession } from "@/server/cli-login/sessions";
import { CLI_PROBLEMS } from "@/server/cli-login/messages";
import { captureError } from "@/shared/lib/observability";

export const runtime = "nodejs";

// The terminal swaps its refresh token for a fresh access token (the session is valid for an hour, renewal runs through this route
// instead of directly against Supabase: the terminal doesn't know its address and key). The refresh token IS the proof, so no
// cookie and no bearer; the rate limit per address only slows trying out. Supabase rotates the refresh token on every renewal: the
// answer contains the new one, and the terminal must store it before it carries on.
const RATE_LIMIT = { limit: 30, windowMs: 10 * 60 * 1000 };

const requestSchema = z.object({ refreshToken: z.string().min(1).max(512) });

export async function POST(req: Request) {
  const m = requestT(req).t.api;

  const rl = await rateLimit(rateLimitKey(req, "cli-refresh"), RATE_LIMIT);
  if (!rl.allowed) return rateLimitedProblem(m.tooManyRequests, rl);

  const input = await readValidatedBody(req, requestSchema, m);
  if (input instanceof Response) return input;

  try {
    const session = await refreshCliSession(input.data.refreshToken);
    if (session === "invalid") return denied("cli-refresh", problem(401, CLI_PROBLEMS.invalidToken, { kind: "invalid_token" }));
    if (!session) return problem(503, CLI_PROBLEMS.unavailable, { kind: "unavailable" });
    // Only registered terminals, only up to the maximum age: the refresh token of a browser session gets nothing here.
    if ((await checkCliSession(session.access_token)) !== "ok") {
      return denied("cli-refresh", problem(401, CLI_PROBLEMS.invalidToken, { kind: "invalid_token" }));
    }
    return NextResponse.json({ session }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    captureError("cli.refresh_failed", err);
    return problem(503, CLI_PROBLEMS.unavailable, { kind: "unavailable" });
  }
}
