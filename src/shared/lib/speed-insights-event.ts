// What Vercel Speed Insights learns about a page view before it is sent (`beforeSend` in the package).
//
// The measuring script sends the page's full address (`location.href`). With us it contains more than belongs in a measurement store:
//
// - Chats and projects carry their identifier in the path (`/chats/<uuid>`, `/projects/<uuid>/chats/<uuid>`). For a load time it
//   doesn't matter which chat it was, and an identifier that belongs to an account has no place in a measurement series.
// - Behind the question mark there may be one-time values (sign-in and confirmation links append `code` or `token_hash`), behind
//   the hash fragments. Both are worthless for a load time.
// - A shared prompt carries its link code in the path (`/shared/<token>`, server/prompt-share.ts). It is no UUID, but a key:
//   whoever knows it reads the prompt. It belongs in a measurement series as little as an identifier.
//
// What remains is the path with `[id]` in place of every UUID and `[token]` in place of the link code. The page pattern (`route`,
// e.g. `/chats/[id]`) stays untouched, it comes from the package and already contains no identifier. What can't be read as an
// address isn't sent: better one measurement less than one we haven't checked.

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const SHARE_TOKEN = /^\/shared\/[^/]+/;

// Something must stand before parsing that resolves a relative address. The value never reaches the output, only the path.
const RESOLVE_BASE = "http://localhost";
const ABSOLUTE_URL = /^[a-z][a-z0-9+.-]*:/i;

export function scrubSpeedInsightsEvent<T extends { url: string }>(event: T): T | null {
  let parsed: URL;
  try {
    parsed = new URL(event.url, RESOLVE_BASE);
  } catch {
    return null;
  }

  const path = parsed.pathname.replace(UUID, "[id]").replace(SHARE_TOKEN, "/shared/[token]");
  // Keep the input's form: with origin in, with origin out, relative in, relative out.
  const url = ABSOLUTE_URL.test(event.url) ? `${parsed.origin}${path}` : path;
  return { ...event, url };
}
