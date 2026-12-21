import "server-only";

import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { lacksSecondFactor } from "@/server/supabase/assurance";
import { secureCookieOptions } from "@/server/supabase/cookie-options";
import { isAppPath, PUBLIC_EXACT, PUBLIC_PREFIXES } from "@/shared/lib/app-routes";

type CookieSet = { name: string; value: string; options: CookieOptions };

// A path for which there is guaranteed no route. A rewrite there makes Next serve the root not-found.tsx with status 404.
const NOT_FOUND_PATH = "/__not-found";

// Which paths a signed-out visitor reaches (PUBLIC_PREFIXES, PUBLIC_EXACT) and which belong to the app (APP_PREFIXES) is in
// shared/lib/app-routes.ts.

/**
 * "Needs a session" is NOT the same as "is an app page": it is also true for
 * every address that matches no route at all. `updateSession` tells the two
 * apart with `isAppPath()`, and so does the CSP choice in `src/proxy.ts`.
 * Exported for tests/guards/route-access.test.ts.
 */
export function requiresSession(pathname: string): boolean {
  // API routes answer for themselves. Every one of them already returns a 401
  // JSON problem response when there is no session (/api/chat, /api/projects,
  // /api/settings/api-key, /api/account), and /api/health is deliberately
  // public so an uptime checker — which has no session — can reach it.
  // Redirecting these to /login would turn a machine-readable 401 into a 302
  // to an HTML page, which every caller here would mis-parse.
  if (pathname.startsWith("/api/")) return false;

  if ((PUBLIC_EXACT as readonly string[]).includes(pathname)) return false;
  return !PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

/**
 * Does this path need a look at the session at all?
 *
 * `supabase.auth.getUser()` used to run on EVERY request, even when fetching `/terms`, `/docs` or the landing page, where nobody
 * cares about the result. For anonymous visitors that was harmless; for signed-in ones it was an extra network round before every
 * page view.
 *
 * Two public paths still need the look, which is why this is not simply `!requiresSession(pathname)`: `/login` and `/signup`
 * redirect signed-in users to `/chats/new`, and for that one must know whether someone is signed in. `/reset-password` and
 * `/auth/*` stay in too: sessions are being created or changed there, and refreshing the cookies runs through exactly this call.
 *
 * The other public pages only lose the cookie refresh while being read. That is harmless: the next step into the app refreshes,
 * and until then nothing happens that would need a valid session.
 */
function needsSessionLookup(pathname: string): boolean {
  if (requiresSession(pathname)) return true;
  return (
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname === "/reset-password" ||
    pathname.startsWith("/reset-password/") ||
    pathname === "/auth" ||
    pathname.startsWith("/auth/")
  );
}

/**
 * Redirect to a sign-in page. The target with its query goes in `next` (`/chats/new?from=<id>` opens the same starting prompt after
 * sign-in); the old address's parameters do not stick to the new one. The form reads `next` only through `safeNextPath`.
 */
function redirectWithNext(request: NextRequest, pathname: string) {
  const redirect = request.nextUrl.clone();
  redirect.pathname = pathname;
  redirect.search = "";
  redirect.searchParams.set("next", `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return NextResponse.redirect(redirect);
}

export async function updateSession(request: NextRequest, requestHeaders: Headers) {
  let response = NextResponse.next({ request: { headers: requestHeaders } });

  // Public pages need no Supabase round. Before creating the client, so really nothing happens, not only before the call.
  if (!needsSessionLookup(request.nextUrl.pathname)) return response;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return response;

  const supabase = createServerClient(url, anon, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet: CookieSet[]) => {
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request: { headers: requestHeaders } });
        toSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, secureCookieOptions(options))
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  if (!user && requiresSession(pathname)) {
    // Neither public nor part of the app: a dead address. It used to go to /login too, so 307 to a page with status 200. A search
    // engine never sees a 404 in that and keeps the address in the index. The rewrite keeps the default "unknown is blocked": even a
    // forgotten app page shows only the 404 when signed out, never its content.
    if (!isAppPath(pathname)) {
      const notFound = request.nextUrl.clone();
      notFound.pathname = NOT_FOUND_PATH;
      notFound.search = "";
      return NextResponse.rewrite(notFound, { request: { headers: requestHeaders } });
    }

    return redirectWithNext(request, "/login");
  }

  // Whoever has set up a second factor sees the app only after proving it. A redirect instead of a refusal: the session is not wrong,
  // it only lacks one more step. The routes under /api check themselves where it matters.
  if (user && isAppPath(pathname) && (await lacksSecondFactor(supabase, user))) {
    return redirectWithNext(request, "/login/second-factor");
  }

  if (user && (pathname === "/login" || pathname === "/signup")) {
    const redirect = request.nextUrl.clone();
    redirect.pathname = "/chats/new";
    return NextResponse.redirect(redirect);
  }

  return response;
}
