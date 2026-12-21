import { NextResponse } from "next/server";
import { z } from "@/shared/lib/zod";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { createClient } from "@/server/supabase/server";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { denied } from "@/server/security/security-log";
import { requestT } from "@/server/i18n";
import { endCliSession, listCliSessions } from "@/server/cli-login/sessions";
import { captureError } from "@/shared/lib/observability";
import { secondFactorRefusal } from "@/server/supabase/second-factor-refusal";

export const runtime = "nodejs";

// An account's terminals for the settings: view (GET) and sign out individually (DELETE ?id=). Only with the cookie, never with
// bearer: a terminal shouldn't see the others or sign them out. Signing out the own device runs through api/cli/logout. The
// account's identifier comes from the session, and the function in the database ends only a session of this account: a foreign
// identifier gives 404, like one already ended.

const LIST_LIMIT = { limit: 120, windowMs: 60 * 60 * 1000 };
const REVOKE_LIMIT = { limit: 60, windowMs: 60 * 60 * 1000 };

const sessionIdSchema = z.string().uuid();

export async function GET(req: Request) {
  const { t } = requestT(req);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return denied("cli-sessions", problem(401, t.api.signInRequired));
  const unproven = await secondFactorRefusal("cli-sessions", supabase, user, t.api.secondFactorRequired);
  if (unproven) return unproven;

  const rl = await rateLimit(rateLimitKey(req, "cli-sessions", user.id), LIST_LIMIT);
  if (!rl.allowed) return rateLimitedProblem(t.api.tooManyRequests, rl);

  try {
    return NextResponse.json({ sessions: await listCliSessions(user.id) }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    captureError("cli.sessions_list_failed", err, { userId: user.id });
    return problem(503, t.cliLogin.errors.unavailable, { kind: "unavailable" });
  }
}

export async function DELETE(req: Request) {
  const { t } = requestT(req);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return denied("cli-sessions", problem(401, t.api.signInRequired));
  const unproven = await secondFactorRefusal("cli-sessions", supabase, user, t.api.secondFactorRequired);
  if (unproven) return unproven;

  const rl = await rateLimit(rateLimitKey(req, "cli-session-revoke", user.id), REVOKE_LIMIT);
  if (!rl.allowed) return rateLimitedProblem(t.api.tooManyRequests, rl);

  const notFound = () =>
    denied("cli-sessions", problem(404, t.cliLogin.errors.sessionNotFound, { kind: "not_found" }), { userId: user.id });
  const parsed = sessionIdSchema.safeParse(new URL(req.url).searchParams.get("id"));
  if (!parsed.success) return notFound();

  try {
    if (!(await endCliSession(parsed.data, user.id, "settings"))) return notFound();
    return NextResponse.json({ ok: true });
  } catch (err) {
    captureError("cli.session_revoke_failed", err, { userId: user.id });
    return problem(503, t.cliLogin.errors.unavailable, { kind: "unavailable" });
  }
}
