// Do NOT move to (auth): (auth) is a route group and disappears from the path, `auth/` here is a real URL segment. The full
// address /auth/callback stands in the redirect URLs in the Supabase dashboard and in the mail templates; changing it breaks
// signing in with Google and GitHub and the mails' links, and only in production, because locally other addresses apply.
import { NextResponse } from "next/server";
import { createClient } from "@/server/supabase/server";
import { safeNextPath, siteUrl } from "@/shared/lib/site-url";

/**
 * The kinds of mail templates (supabase/templates/) whose links are redeemed here. The email change (`email_change`) is missing
 * deliberately: the app offers none, and what nobody requests isn't redeemed either. Whoever builds in a change adds the kind here.
 */
const MAIL_TYPES = ["recovery", "signup", "invite"] as const;
const isMailType = (type: string): type is (typeof MAIL_TYPES)[number] =>
  (MAIL_TYPES as readonly string[]).includes(type);

const failed = () => NextResponse.redirect(siteUrl("/login?error=auth_callback_failed"));

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const tokenHashes = url.searchParams.getAll("token_hash");
  const types = url.searchParams.getAll("type");

  // Only a path of the app, never a foreign address; the same check as in the sign-in form (safeNextPath).
  const next = safeNextPath(url.searchParams.get("next"));

  // If signing in at Google or GitHub fails, Supabase appends `error` to this address instead of a `code`. That gets a message of
  // its own: `access_denied` is the default when one aborts oneself (RFC 6749 §4.1.2.1), everything else an error at the provider. A
  // message about an expired mail link wouldn't fit.
  const oauthError = url.searchParams.get("error");
  if (oauthError) {
    const reason = oauthError === "access_denied" ? "oauth_cancelled" : "oauth_failed";
    return NextResponse.redirect(siteUrl(`/login?error=${reason}`));
  }

  // Our templates set token_hash and type once each. A link that carries one several times puts a foreign token before the real one
  // and would sign into another account (sign-in CSRF): none of it is redeemed.
  if (tokenHashes.length > 1 || types.length > 1) return failed();
  const [tokenHash] = tokenHashes;
  const [type] = types;

  const supabase = await createClient();

  // The way of the mail links: the template passes token_hash and type, the server redeems them. That needs no PKCE cookie, so the
  // link also works in another browser, and token_hash stands in the query where the server can read it (unlike an #access_token in the fragment).
  if (tokenHash && type) {
    if (!isMailType(type)) return failed();
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    // A reset link always leads to "New password", whatever `next` says: it says there for which account.
    if (!error) return NextResponse.redirect(siteUrl(type === "recovery" ? "/reset-password/update" : next));
  } else if (code) {
    // The PKCE way: signing in with Google and GitHub and links with `code`.
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(siteUrl(next));
  }

  return failed();
}
