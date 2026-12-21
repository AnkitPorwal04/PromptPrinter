import "server-only";

import { captureError } from "@/shared/lib/observability";
import { logSecurityEvent, safeSecurityContext } from "@/server/security/security-log";
import { createAdminClient } from "@/server/supabase/admin";
import type { Json } from "@/shared/supabase/database.types";

// Events that have to stay longer than the log: changes to keys and consent, deleting an account. They are also in
// public.security_events, a table for the server only and append-only. A database job deletes them after 180 days (docs/SETUP.md,
// "Security log").

export type DurableSecurityEvent =
  | "api_key.saved"
  | "api_key.activated"
  | "api_key.removed"
  | "consent.zai_granted"
  | "consent.zai_withdrawn"
  | "account.deleted"
  | "cli.login_approved"
  | "cli.login_denied"
  | "cli.session_issued"
  | "cli.session_revoked"
  | "mfa.enabled"
  | "mfa.disabled"
  | "mfa.recovery_used"
  | "mfa.recovery_codes_renewed"
  | "prompt.shared"
  | "prompt.unshared";

type Details = Record<string, string | number | boolean | null>;

/**
 * Writes the event to the log and the table. Never throws: if the record fails, the user's action stays valid anyway and the
 * failure is in the log. Awaited, because a function on Vercel ends with the response.
 */
export async function recordSecurityEvent(
  event: DurableSecurityEvent,
  userId: string,
  details: Details = {}
): Promise<void> {
  logSecurityEvent(event, { userId, ...details });
  try {
    const { error } = await createAdminClient()
      .from("security_events")
      .insert({ event, user_id: userId, details: safeSecurityContext(details) as NonNullable<Json> });
    if (error) throw error;
  } catch (err) {
    captureError("security_events.write_failed", err, { event, userId });
  }
}
