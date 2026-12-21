import "server-only";

import { siteUrl } from "@/shared/lib/site-url";

/**
 * Does a cookie POST come from the own site? The browser sets `Origin` on every POST itself and lets no page forge it. Only
 * holds if the header is there and names exactly the own address (NEXT_PUBLIC_APP_URL, otherwise the local default): a
 * missing header or `null` (sandbox, redirected request) counts as foreign. A second line next to `sameSite=lax` for the
 * approval of the command-line login, where a planted click signs in a foreign device.
 */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(siteUrl()).origin;
  } catch {
    return false;
  }
}
