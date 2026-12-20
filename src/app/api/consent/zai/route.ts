import { NextResponse } from "next/server";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { createClient } from "@/server/supabase/server";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { setZaiConsent } from "@/server/consent";
import { requestT } from "@/server/i18n";
import { captureError } from "@/shared/lib/observability";
import { denied } from "@/server/security/security-log";
import { secondFactorRefusal } from "@/server/supabase/second-factor-refusal";

export const runtime = "nodejs";

/**
 * Die Zustimmung zur Übermittlung an Z.ai erteilen (POST) oder widerrufen
 * (DELETE). Siehe server/consent.ts für Grund und Grenzen.
 *
 * Nur mit Sitzung, die Kennung kommt aus der Sitzung und nie aus dem Körper:
 * niemand kann für ein anderes Konto zustimmen. Es gibt keinen Körper.
 */
const LIMIT = { limit: 20, windowMs: 60 * 60 * 1000 };

async function change(req: Request, granted: boolean): Promise<Response> {
  const m = requestT(req).t.api;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return denied("consent", problem(401, m.signInRequired));
  const unproven = await secondFactorRefusal("consent", supabase, user, m.secondFactorRequired);
  if (unproven) return unproven;

  const rl = await rateLimit(rateLimitKey(req, "consent", user.id), LIMIT);
  if (!rl.allowed) return rateLimitedProblem(m.tooManyRequests, rl);

  try {
    await setZaiConsent(user.id, granted);
  } catch (err) {
    captureError("consent.zai.failed", err, { granted });
    return problem(503, m.chatUnavailable);
  }
  return NextResponse.json({ ok: true, granted });
}

export const POST = (req: Request) => change(req, true);
export const DELETE = (req: Request) => change(req, false);
