import "server-only";

import { createHash, randomInt } from "node:crypto";
import { createAdminClient } from "@/server/supabase/admin";
import { USER_CODE_ALPHABET } from "@/shared/lib/cli-user-code";

// The second factor's recovery codes (table mfa_recovery_codes): the way back when the device is gone. The user sees them exactly
// once, only the hash is stored. They only work together with the password, because redeeming needs a session. Every function
// throws on a database error, and the route then answers 503.

const TABLE = "mfa_recovery_codes";

/** Ten, as at most services: enough for years, and one sheet of paper long. */
export const RECOVERY_CODE_COUNT = 10;

// 16 characters out of 28 are about 77 bits: too much to guess, even with a dump of the table. SHA-256 is therefore enough, and a
// password KDF would add nothing. The account is part of the hash so equal codes of two accounts don't show.
const CODE_CHARS = 16;
const GROUP_CHARS = 4;

function hashCode(userId: string, code: string): string {
  return createHash("sha256").update(`${userId}:${code}`).digest("hex");
}

function newCode(): string {
  let code = "";
  for (let i = 0; i < CODE_CHARS; i += 1) code += USER_CODE_ALPHABET[randomInt(USER_CODE_ALPHABET.length)];
  return code;
}

const formatCode = (code: string) => code.match(new RegExp(`.{${GROUP_CHARS}}`, "g"))!.join("-");

/** What was typed, without separators and in upper case, or null if it cannot be a code. */
export function normalizeRecoveryCode(raw: string): string | null {
  const code = raw.toUpperCase().replace(/[\s-]/g, "");
  if (code.length !== CODE_CHARS || [...code].some((c) => !USER_CODE_ALPHABET.includes(c))) return null;
  return code;
}

/** Replaces all codes of this account and returns the new ones, this once, formatted for writing down. */
// Insert first, then delete the older rows: if the insert fails, the old codes stay valid instead of leaving the account without a
// way back. If only the delete fails, it throws: the new codes have not been handed out yet.
export async function replaceRecoveryCodes(userId: string): Promise<string[]> {
  const admin = createAdminClient();
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newCode);
  const { data, error } = await admin
    .from(TABLE)
    .insert(codes.map((code) => ({ user_id: userId, code_hash: hashCode(userId, code) })))
    .select("id");
  if (error) throw new Error(`mfa_recovery_codes insert: ${error.message}`);
  const fresh = (data ?? []).map((row) => row.id);
  const { error: deleteError } = await admin
    .from(TABLE)
    .delete()
    .eq("user_id", userId)
    .not("id", "in", `(${fresh.join(",")})`);
  if (deleteError) throw new Error(`mfa_recovery_codes delete: ${deleteError.message}`);
  return codes.map(formatCode);
}

/**
 * Redeems a code: a single update that only hits an open row of this account. The same code works only once, even with two
 * simultaneous requests. `false` for anything that is not an open code of this account.
 */
export async function redeemRecoveryCode(userId: string, raw: string): Promise<boolean> {
  const code = normalizeRecoveryCode(raw);
  if (!code) return false;
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .update({ used_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("code_hash", hashCode(userId, code))
    .is("used_at", null)
    .select("id");
  if (error) throw new Error(`mfa_recovery_codes redeem: ${error.message}`);
  return (data?.length ?? 0) > 0;
}

/** How many codes are still open, for the settings. */
export async function countRecoveryCodes(userId: string): Promise<number> {
  const { count, error } = await createAdminClient()
    .from(TABLE)
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("used_at", null);
  if (error) throw new Error(`mfa_recovery_codes count: ${error.message}`);
  return count ?? 0;
}

export async function deleteRecoveryCodes(userId: string): Promise<void> {
  const { error } = await createAdminClient().from(TABLE).delete().eq("user_id", userId);
  if (error) throw new Error(`mfa_recovery_codes delete: ${error.message}`);
}
