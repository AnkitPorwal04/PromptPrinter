import "server-only";

import { recordSecurityEvent } from "@/server/security/security-events";
import { createAdminClient } from "@/server/supabase/admin";

// An account's terminal sessions (table cli_sessions): visible, revocable one by one, with a maximum age. The terminal keeps
// a real Supabase session; there is deliberately no token type of its own (docs/SETUP.md, "Terminal sign-in"). Only the
// server reads and writes. Every function throws on a database error, and the routes then answer 503.

const TABLE = "cli_sessions";

/**
 * A terminal stays signed in for this long at most, after that it is signed in again (one code, one click). The session
 * cannot be extended: Supabase Auth's time-box only exists in the Pro plan, so the end is in the table, and a database job
 * ends expired sessions (migration, prune_cli_login).
 */
export const CLI_SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** "Last used" is fine roughly; a write per chat turn is not. */
const LAST_USED_RESOLUTION_MS = 15 * 60 * 1000;

export type CliSessionRow = {
  id: string;
  clientName: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
};

/**
 * Session and account from the JWT, without checking the signature: the token has just come from the auth server, or
 * getUser() has just verified it. `null` for anything that is not such a token.
 */
function claimsOfToken(accessToken: string): { sessionId: string; userId: string } | null {
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf8"));
    if (typeof payload.session_id !== "string" || typeof payload.sub !== "string") return null;
    return { sessionId: payload.session_id, userId: payload.sub };
  } catch {
    return null;
  }
}

/** Registers a freshly issued session. `false` if the token names no session or the registration fails. */
export async function registerCliSession(accessToken: string, clientName: string): Promise<boolean> {
  const claims = claimsOfToken(accessToken);
  if (!claims) return false;
  const { error } = await createAdminClient().from(TABLE).insert({
    session_id: claims.sessionId,
    user_id: claims.userId,
    client_name: clientName,
    expires_at: new Date(Date.now() + CLI_SESSION_MAX_AGE_MS).toISOString(),
  });
  return !error;
}

/**
 * Ends exactly this session at Supabase Auth. `false` if it does not belong to this account, is already gone or is no
 * terminal session at all: the database function only hits entries from cli_sessions, never a browser.
 */
export async function endCliSession(
  sessionId: string,
  userId: string,
  via: "settings" | "max_age"
): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("end_cli_session", {
    target_session: sessionId,
    target_user: userId,
  });
  if (error) throw new Error(`end_cli_session: ${error.message}`);
  if (!data) return false;
  await recordSecurityEvent("cli.session_revoked", userId, { via });
  return true;
}

/** This session's entry, looked up by session AND account. `null` without an entry, throws on a read error. */
async function readCliSession(admin: ReturnType<typeof createAdminClient>, claims: { sessionId: string; userId: string }) {
  const { data, error } = await admin
    .from(TABLE)
    .select("expires_at, last_used_at")
    .eq("session_id", claims.sessionId)
    .eq("user_id", claims.userId)
    .maybeSingle();
  if (error) throw new Error(`cli_sessions select: ${error.message}`);
  return data;
}

/**
 * Is this a registered terminal session, even one over the maximum age? For signing out, after the auth server has accepted
 * the token: whoever signs out ends the session, however old it is. Writes nothing.
 */
export async function isCliSession(accessToken: string): Promise<boolean> {
  const claims = claimsOfToken(accessToken);
  return claims !== null && Boolean(await readCliSession(createAdminClient(), claims));
}

export type CliSessionVerdict = "ok" | "unknown" | "expired";

/**
 * May this session keep working? For the chat and for renewing, after the auth server has accepted the token.
 *   "unknown"  not registered: no terminal, e.g. the token of a browser session
 *   "expired"  older than the maximum age, also ended right here
 */
export async function checkCliSession(accessToken: string): Promise<CliSessionVerdict> {
  const claims = claimsOfToken(accessToken);
  if (!claims) return "unknown";

  const admin = createAdminClient();
  const data = await readCliSession(admin, claims);
  if (!data) return "unknown";

  if (new Date(data.expires_at).getTime() <= Date.now()) {
    await endCliSession(claims.sessionId, claims.userId, "max_age");
    return "expired";
  }

  if (Date.now() - new Date(data.last_used_at).getTime() >= LAST_USED_RESOLUTION_MS) {
    // Best effort: "last used" must never hold up a chat turn.
    await admin
      .from(TABLE)
      .update({ last_used_at: new Date().toISOString() })
      .eq("session_id", claims.sessionId)
      .eq("user_id", claims.userId);
  }
  return "ok";
}

/** This account's signed-in terminals, newest first, without those already expired. */
export async function listCliSessions(userId: string): Promise<CliSessionRow[]> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .select("session_id, client_name, created_at, last_used_at, expires_at")
    .eq("user_id", userId)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });
  if (error) throw new Error(`cli_sessions select: ${error.message}`);
  return (data ?? []).map((row) => ({
    id: row.session_id,
    clientName: row.client_name,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    expiresAt: row.expires_at,
  }));
}
