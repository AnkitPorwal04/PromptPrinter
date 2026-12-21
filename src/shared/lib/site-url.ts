// Canonical base URL for building absolute auth-redirect links (signup confirm,
// password recovery). Prefer the explicit NEXT_PUBLIC_APP_URL so the link is
// deterministic regardless of how the server is reached, under Docker the dev
// server binds to 0.0.0.0, and `window.location.origin` would otherwise bake
// the unreachable `http://0.0.0.0:3000` into the email. Falls back to the live
// browser origin, then a localhost default for SSR without the env var.
export function siteUrl(path = ""): string {
  // `||` and trim, not `??`: an empty `NEXT_PUBLIC_APP_URL=` gave the base "", so "/auth/callback" instead of an absolute address
  // (redirect() throws on that, a reset mail linked into nothing). The literal `process.env.NEXT_PUBLIC_APP_URL` must stay, only that
  // way Next replaces it in the client bundle.
  const base =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    (typeof window !== "undefined" ? window.location.origin : "http://localhost:3000");
  const trimmed = base.replace(/\/+$/, "");
  if (!path) return trimmed;
  return `${trimmed}${path.startsWith("/") ? "" : "/"}${path}`;
}

/**
 * Validates that a `?next=` redirect target (login/signup) is an in-app path before handing it to router.push(), never an
 * attacker-supplied absolute or protocol-relative URL from a crafted link. Also used by the auth callback route
 * (app/auth/callback/route.ts), so there is one check, not two that drift apart. It rejects a leading "//" (a protocol-relative
 * URL still passes a plain `startsWith("/")` check, and the login form pushes the value as-is, with no siteUrl() prefix to
 * neutralize it).
 *
 * The browser reads the value with the URL parser, not as text: it strips tab and newline and takes the backslash as a slash, so
 * "/\host" leads to a foreign host. The check therefore rejects these characters and resolves afterwards itself. The raw value is
 * returned; the path form "//host" from "/a/..//host" is rejected because it would be protocol-relative again as new input.
 */
export function safeNextPath(raw: string | null, fallback = "/chats/new"): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return fallback;
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return fallback;
  const base = "https://app.invalid";
  try {
    const url = new URL(raw, base);
    if (url.origin !== base || url.pathname.startsWith("//")) return fallback;
  } catch {
    return fallback;
  }
  return raw;
}
