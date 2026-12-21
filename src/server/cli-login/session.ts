import "server-only";

import { createClient } from "@supabase/supabase-js";
import { isCliSession } from "@/server/cli-login/sessions";
import { createAdminClient } from "@/server/supabase/admin";

// The command line's own Supabase session. No home-made kind of token (decision, docs/SETUP.md, "Terminal sign-in"): the
// routes read and write with the user's client under RLS, and a bearer token is exactly the token Supabase also gives the
// browser. server/cli-login/sessions.ts makes it visible and revocable. It is issued without mail: generateLink creates a
// sign-in link whose hash the server redeems itself (verifyOtp); the link never leaves the server. The result is a new
// session with its own session_id, separate from the browser's; the link can only be redeemed once. Side effect:
// app_metadata.provider is "email" afterwards, own fields like the Z.ai consent stay, and the app reads provider nowhere.

export type CliSession = {
  access_token: string;
  refresh_token: string;
  /** Unix seconds when the access token expires. */
  expires_at: number;
  /** Seconds it is valid from now. */
  expires_in: number;
  token_type: "bearer";
};

/** A client without session and without storage: it keeps nothing between calls. */
function anonClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

function toCliSession(session: {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  expires_in: number;
}): CliSession {
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at ?? Math.floor(Date.now() / 1000) + session.expires_in,
    expires_in: session.expires_in,
    token_type: "bearer",
  };
}

/**
 * Issues account `userId` a session for the command line. `null` if that fails (account gone, no email address, the auth
 * server refuses): the caller then reports an error and the request is used up. Last it checks that the session really
 * belongs to this account: generateLink creates a NEW account for an unknown address, and an account deleted between
 * approval and pickup must not get a session.
 */
export async function issueCliSession(userId: string): Promise<CliSession | null> {
  const admin = createAdminClient();

  const { data: found, error: findError } = await admin.auth.admin.getUserById(userId);
  const email = found?.user?.email;
  if (findError || !email) return null;

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash) return null;

  const { data: verified, error: verifyError } = await anonClient().auth.verifyOtp({
    token_hash: tokenHash,
    type: "magiclink",
  });
  if (verifyError || !verified.session || verified.user?.id !== userId) return null;
  return toCliSession(verified.session);
}

/**
 * Exchanges a refresh token for a new session. `"invalid"` if the auth server rejects the token (expired, used too often,
 * session ended): the terminal must sign in again. `null` if the auth server does not answer: try again later.
 */
export async function refreshCliSession(refreshToken: string): Promise<CliSession | "invalid" | null> {
  const { data, error } = await anonClient().auth.refreshSession({ refresh_token: refreshToken });
  if (data?.session) return toCliSession(data.session);
  const status = error?.status;
  if (typeof status === "number" && status >= 400 && status < 500) return "invalid";
  return null;
}

/**
 * Ends exactly the session this access token belongs to (scope local): the browser session and other devices stay. Returns
 * the account, `"unauthorized"` if the token no longer applies, `null` if the auth server does not answer. The token is
 * verified at the auth server first, not just read. With `terminalOnly` (signing out in the terminal) only a registered
 * terminal session ends; any other is `"unauthorized"`. Only a verified token reaches the table: a self-built JWT never does.
 */
export async function revokeCliSession(
  accessToken: string,
  { terminalOnly = false }: { terminalOnly?: boolean } = {}
): Promise<{ userId: string } | "unauthorized" | null> {
  const admin = createAdminClient();
  const { data, error } = await admin.auth.getUser(accessToken);
  if (!data?.user) {
    const status = error?.status;
    return typeof status === "number" && status >= 400 && status < 500 ? "unauthorized" : null;
  }
  if (terminalOnly && !(await isCliSession(accessToken))) return "unauthorized";
  const { error: signOutError } = await admin.auth.admin.signOut(accessToken, "local");
  return signOutError ? null : { userId: data.user.id };
}
