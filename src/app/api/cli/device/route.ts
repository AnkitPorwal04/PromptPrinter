import { NextResponse } from "next/server";
import { z } from "@/shared/lib/zod";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { readValidatedBody } from "@/server/http/validated-body";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { requestT } from "@/server/i18n";
import { cleanClientName, DEVICE_REQUEST_TTL_MS, POLL_INTERVAL_SECONDS } from "@/server/cli-login/codes";
import { requestContext } from "@/server/cli-login/request-context";
import { createDeviceRequest } from "@/server/cli-login/store";
import { CLI_PROBLEMS } from "@/server/cli-login/messages";
import { formatUserCode } from "@/shared/lib/cli-user-code";
import { siteUrl } from "@/shared/lib/site-url";
import { captureError, logEvent } from "@/shared/lib/observability";

export const runtime = "nodejs";

// Step 1 of signing in by device code: the terminal asks for a code. Anonymous, because it has nothing yet; hence the rate limit
// per address before everything else, also before reading the body. 20 in ten minutes is far more than a human starts sign-ins and
// keeps the table small.
// Address, approximate place and program stay with the request: the confirmation page shows them so the user recognises a foreign
// request. The device code goes back only to the terminal (and is stored only as a hash), the user code is for the human. The
// confirmation page's address carries NO code: a prefilled link would help anyone who wants to slip the user the code of a foreign device.
const RATE_LIMIT = { limit: 20, windowMs: 10 * 60 * 1000 };

// The name is a suggestion of the terminal; it is shortened and cleaned afterwards (cleanClientName).
const requestSchema = z.object({ clientName: z.string().max(200).optional() });

export async function POST(req: Request) {
  const { t } = requestT(req);
  const m = t.api;

  const rl = await rateLimit(rateLimitKey(req, "cli-device"), RATE_LIMIT);
  if (!rl.allowed) return rateLimitedProblem(m.tooManyRequests, rl);

  const input = await readValidatedBody(req, requestSchema, m);
  if (input instanceof Response) return input;

  try {
    const created = await createDeviceRequest(cleanClientName(input.data.clientName), requestContext(req));
    logEvent("cli.device_requested", {});
    return NextResponse.json(
      {
        deviceCode: created.deviceCode,
        userCode: formatUserCode(created.userCode),
        verificationUri: siteUrl("/cli"),
        expiresIn: DEVICE_REQUEST_TTL_MS / 1000,
        interval: POLL_INTERVAL_SECONDS,
      },
      { headers: { "cache-control": "no-store" } }
    );
  } catch (err) {
    captureError("cli.device_request_failed", err);
    return problem(503, CLI_PROBLEMS.unavailable, { kind: "unavailable" });
  }
}
