import "server-only";

import { problem } from "@/server/http/api-problem";
import { denied } from "@/server/security/security-log";
import { lacksSecondFactor } from "@/server/supabase/assurance";

type Client = Parameters<typeof lacksSecondFactor>[0];
type User = Parameters<typeof lacksSecondFactor>[1] & { id: string };

/**
 * Die Absage einer Route, wenn der Sitzung aus dem Cookie der zweite Faktor fehlt, sonst `null`. Sie steht direkt nach der
 * Sitzung, vor Rumpf, Ratenlimit und Datenbank. Terminal-Sitzungen (Bearer) laufen nicht hierüber: sie sind immer AAL1
 * und wurden beim Freigeben geprüft (docs/SETUP.md, "Second factor").
 */
export async function secondFactorRefusal(route: string, supabase: Client, user: User, message: string): Promise<Response | null> {
  if (!(await lacksSecondFactor(supabase, user))) return null;
  return denied(route, problem(403, message, { code: "aal2_required" }), { userId: user.id });
}
