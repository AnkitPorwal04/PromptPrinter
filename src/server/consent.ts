import "server-only";

import { recordSecurityEvent } from "@/server/security/security-events";
import { createAdminClient } from "@/server/supabase/admin";

/**
 * Consent to the transfer to Z.ai (Singapore).
 *
 * On the server key (free allowance, admin) every chat message goes to Z.ai. For Singapore (and China, where Z.ai group
 * companies cannot be ruled out) there is neither an EU adequacy decision nor a recognition by the Swiss Federal Council,
 * and Z.ai's agreement contains no standard contractual clauses. What remains as a basis is explicit, informed consent
 * (Art. 49(1)(a) GDPR, Art. 17(1)(a) revFADP). So the chat asks once before the first turn runs on the server key, and the
 * server checks it on every turn.
 *
 * ⚠️ This is a stopgap, not a cure. The EDPB sees consent as an exception for occasional transfers, not a permanent one;
 * the clean solution is standard contractual clauses from Z.ai or a provider that has them.
 *
 * Stored on the account, in `app_metadata` (Supabase Auth): writable only with the service-role key, so the user cannot set
 * it themselves, and it needs no table and no migration. Only the latest state is there; that and when consent was given or
 * withdrawn is held by the security log (server/security/security-events.ts). Whoever changes the notice text materially
 * raises ZAI_CONSENT_VERSION, and the chat asks again.
 */
export const ZAI_CONSENT_VERSION = "2026-11-08";

export type ZaiConsent = { version: string; at: string };

/** Has this account agreed to the current version of the notice? */
export function zaiConsentOf(appMetadata: unknown): ZaiConsent | null {
  const raw = (appMetadata as { zai_consent?: Partial<ZaiConsent> | null } | null | undefined)?.zai_consent;
  if (!raw || raw.version !== ZAI_CONSENT_VERSION || typeof raw.at !== "string") return null;
  return { version: raw.version, at: raw.at };
}

export function hasZaiConsent(appMetadata: unknown): boolean {
  return zaiConsentOf(appMetadata) !== null;
}

/** Writes the consent (or deletes it, with `granted: false`). Throws on error. */
export async function setZaiConsent(userId: string, granted: boolean): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin.auth.admin.updateUserById(userId, {
    // `null` removes the key; the other fields in app_metadata stay.
    app_metadata: { zai_consent: granted ? { version: ZAI_CONSENT_VERSION, at: new Date().toISOString() } : null },
  });
  if (error) throw error;
  await recordSecurityEvent(granted ? "consent.zai_granted" : "consent.zai_withdrawn", userId, {
    version: ZAI_CONSENT_VERSION,
  });
}
