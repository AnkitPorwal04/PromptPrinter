import { createClient } from "@/server/supabase/server";
import { denied } from "@/server/security/security-log";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import {
  PROFILE_COLUMNS,
  accountExportStream,
  buildAccountSection,
  exportFilename,
} from "@/server/account-export";
import { requestT } from "@/server/i18n";
import { listCliSessions, type CliSessionRow } from "@/server/cli-login/sessions";
import { captureError, logEvent } from "@/shared/lib/observability";
import { secondFactorRefusal } from "@/server/supabase/second-factor-refusal";

export const runtime = "nodejs";
// A streamed export of large accounts may run longer than an ordinary answer; in the end it is a sequence of page queries.
export const maxDuration = 120;

/**
 * All data of the signed-in account as a JSON download. What is in it and why not more stands in server/account-export.ts.
 * GET instead of POST, on purpose: the button in the settings is an ordinary link with `download`, which the browser itself saves
 * as a file (progress, abort, error display included), without the file first having to run through a page's memory. That a GET
 * nevertheless has no side effect here is ensured by two things: it only reads, and the route rejects a cross-site request
 * (Sec-Fetch-Site: cross-site). A foreign page could otherwise let a user's browser load a file with their data; it couldn't read
 * it, but it is a download nobody triggered.
 */
export async function GET(req: Request) {
  const { t } = requestT(req);
  const m = t.api;

  if (req.headers.get("sec-fetch-site") === "cross-site") {
    return denied("account-export", problem(403, "Cross-site export requests are not allowed."));
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  // The identifier comes from the verified session, never from the request.
  if (!user) return denied("account-export", problem(401, m.accountNotSignedIn));
  const unproven = await secondFactorRefusal("account-export", supabase, user, m.secondFactorRequired);
  if (unproven) return unproven;

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) {
    captureError("account.export_profile_failed", profileError, { userId: user.id });
    return problem(503, m.accountExportFailed);
  }

  // An export reads a lot. A few per hour suffice for anyone who really needs it and keep the route small as a load source. As
  // everywhere: the operator is exempt.
  const isAdmin = profile?.is_admin ?? false;
  if (!isAdmin) {
    const rl = await rateLimit(rateLimitKey(req, "account-export", user.id), { limit: 5, windowMs: 60 * 60 * 1000 });
    if (!rl.allowed) return rateLimitedProblem(m.tooManyRequests, rl);
  }

  // Only the server reads the terminals (cli_sessions has no right for the user client). The same function as in the settings, with
  // the identifier from the verified session: the export sees no more than the person sees there. Few rows, so up front, and if it
  // fails there is no file.
  let terminalSessions: CliSessionRow[];
  try {
    terminalSessions = await listCliSessions(user.id);
  } catch (error) {
    captureError("account.export_terminals_failed", error, { userId: user.id });
    return problem(503, m.accountExportFailed);
  }

  const now = new Date();
  logEvent("account.export", { userId: user.id });

  const stream = accountExportStream({
    supabase,
    userId: user.id,
    account: buildAccountSection(user, profile),
    note: m.accountExportNote,
    terminalSessions,
    now,
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="${exportFilename(now)}"`,
      // Personal data: cache nowhere, and the browser shouldn't reinterpret the type.
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
