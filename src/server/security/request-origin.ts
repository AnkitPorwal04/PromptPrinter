import "server-only";

import { bearerToken } from "@/server/supabase/bearer";
import { siteUrl } from "@/shared/lib/site-url";

/**
 * The one barrier against forged requests (CSRF) on the API routes; it runs in src/proxy.ts before every route. The session cookie
 * only has the library's `sameSite=lax`, which stops neither a neighbouring subdomain nor a browser that does not enforce Lax.
 */

/**
 * Routes without a cookie that foreign callers may use: the terminal calls the device routes with a code or token. Exact paths,
 * no prefix: `/api/cli/approve` takes the cookie and stays under the barrier.
 */
export const CROSS_ORIGIN_API_ROUTES = [
  "/api/cli/device",
  "/api/cli/token",
  "/api/cli/refresh",
  "/api/cli/logout",
] as const;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Sec-Fetch-Site first, because the browser sets it itself and no page can change it; `same-site` counts as foreign, which is
 * exactly the neighbouring subdomain. On plain http (own installation) the header is missing, then Origin decides. Without both it
 * is no browser, so no forged request either: every browser sends Origin on POST, PATCH and DELETE.
 */
function isCrossOriginBrowserRequest(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite) return fetchSite !== "same-origin" && fetchSite !== "none";

  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin !== new URL(siteUrl()).origin;
  } catch {
    return true; // "null" from a sandbox or redirect
  }
}

/**
 * Must the proxy reject this request with 403? Bearer is exempt: a foreign page cannot set that header without CORS approval, and
 * whoever says Bearer is never served with the cookie (createClientForRequest).
 */
export function isForbiddenCrossOriginApiCall(request: Request, pathname: string): boolean {
  if (!pathname.startsWith("/api/") || SAFE_METHODS.has(request.method)) return false;
  if ((CROSS_ORIGIN_API_ROUTES as readonly string[]).includes(pathname)) return false;
  if (bearerToken(request) !== null) return false;
  return isCrossOriginBrowserRequest(request);
}
