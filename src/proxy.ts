import { type NextRequest } from "next/server";
import { updateSession } from "@/server/supabase/middleware";
import { buildCsp, buildStaticCsp, thirdPartiesFor } from "@/server/security/csp";
import { problem } from "@/server/http/api-problem";
import { isForbiddenCrossOriginApiCall } from "@/server/security/request-origin";
import { isAppPath } from "@/shared/lib/app-routes";

// Next's proxy convention (called "middleware" up to version 15): runs on the Node.js server before every route the matcher below
// matches. A runtime can't be chosen here, `runtime` in the config object is a build error.
export async function proxy(request: NextRequest) {
  // Before everything else: a forged request gets neither a session round nor the route.
  if (isForbiddenCrossOriginApiCall(request, request.nextUrl.pathname)) {
    return problem(403, "This request didn't come from this site.", { kind: "origin" });
  }

  // Base64, because a CSP nonce knows only this alphabet: the hyphens of a UUID are invalid there.
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");

  // Only x-nonce goes on the request (layout.tsx reads it through headers() and passes it to next-themes). The policy itself belongs
  // on the response alone: on the request nobody would read it, and an upstream proxy that mirrors request headers into the
  // response would produce a second, ambiguous policy.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);

  const response = await updateSession(request, requestHeaders);

  // Two policies, not one (derivation in server/security/csp.ts): only `(app)/*` reads the nonce through headers(). Every other
  // page is static, its hydration scripts carry no nonce, under the strict policy it wouldn't hydrate. That also holds for the 404
  // of a dead address, so `isAppPath()` (shared/lib/app-routes.ts) decides and not whether the path requires a session. Third
  // parties (captcha) stand only in the policy of the routes that load them.
  const pathname = request.nextUrl.pathname;
  const parties = thirdPartiesFor(pathname);
  const csp = isAppPath(pathname) ? buildCsp(nonce, parties) : buildStaticCsp(parties);
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
