import "server-only";

import { problem } from "@/server/http/api-problem";
import { denied } from "@/server/security/security-log";
import { lacksSecondFactor } from "@/server/supabase/assurance";

type Client = Parameters<typeof lacksSecondFactor>[0];
type User = Parameters<typeof lacksSecondFactor>[1] & { id: string };

/**
 * A route's refusal when the cookie's session lacks the second factor, otherwise `null`. It stands directly after the session,
 * before body, rate limit and database. Terminal sessions (Bearer) do not go through here: they are always AAL1 and were checked
 * when approved (docs/SETUP.md, "Second factor").
 */
export async function secondFactorRefusal(route: string, supabase: Client, user: User, message: string): Promise<Response | null> {
  if (!(await lacksSecondFactor(supabase, user))) return null;
  return denied(route, problem(403, message, { code: "aal2_required" }), { userId: user.id });
}
