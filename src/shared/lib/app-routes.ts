// The route lists of the access rule, in ONE place: the paths of the signed-in app (APP_PREFIXES) and everything a signed-out
// visitor may reach (PUBLIC_PREFIXES, PUBLIC_EXACT). Whoever adds a page enters it here.
//
// Three places must give the same answer to "does this path belong to the app?": the login redirect (server/supabase/middleware.ts),
// the CSP choice in src/proxy.ts (nonce policy only for the app) and robots.ts (don't crawl). Each kept its own copy of the list,
// or went without, sending everything unknown to /login; that was wrong for search engines: a dead address answered with 307 to a
// page with status 200, never with 404.
//
// That the lists are complete is checked by tests/guards/route-access.test.ts against the folders under src/app. A new folder
// without an entry here makes the test fail, instead of being silently guarded only by the (app) layout (app) or answering 404
// signed out (public).
export const APP_PREFIXES = [
  "/chats",
  "/projects",
  "/prompts",
  "/settings",
  "/usage",
  // Confirmation of the terminal sign-in (api/cli), signed in and without a link code.
  "/cli",
  // Redirects to /usage via next.config.ts and therefore never reaches the proxy. Stays listed so robots.txt keeps excluding the old address.
  "/admin",
] as const;

// Everything a signed-out visitor may reach. Anything not listed needs a
// session.
//
// This used to be the other way round — an allowlist of PROTECTED prefixes —
// which is a hand-maintained duplicate of the route tree, and it had already
// drifted: /prompts was added without being listed, so it was guarded only by
// the (app) layout's own check, one layer later than intended. Inverting the
// default means the failure mode of forgetting an entry flips from "new page is
// unguarded" to "new public page answers 404 while signed out", which is
// visible the first time anyone opens it instead of silent. Only the app's own
// paths (APP_PREFIXES above) redirect to /login; see updateSession in
// server/supabase/middleware.ts.
export const PUBLIC_PREFIXES = [
  "/login",
  "/signup",
  "/reset-password",
  "/auth", // the OAuth/email callback completes the session, so it can't need one
  // No "/features": next.config.ts redirects it to /#features, and
  // next.config redirects resolve before the proxy runs, so the path never
  // reaches this check.
  "/open-source", // free and open source: the demo, self-hosting, the licence
  "/skill", // the skill /pp to download
  "/terminal", // the terminal app, "CLI" in the header (/cli is the confirmation of the device sign-in)
  "/mcp", // the terminal app's MCP server
  "/shared", // a prompt shared by link (server/prompt-share.ts), noindex
  "/docs",
  "/terms",
  "/cookies",
  "/acceptable-use",
  "/privacy",
  "/legal-notice",
  "/contact",
  "/about",
  "/compare",
  "/tasks", // What an AI must know for a task, one page per task (features/marketing/lib/task-guides.ts)
  "/prompt-engineering", // the prompting guide (features/marketing/lib/guide-nav.ts)
  "/fonts", // the PDF export's font (features/prompts/lib/pdf-export.ts); the proxy's matcher only skips images
] as const;

// Metadata routes Next serves from the app directory. Exact matches only, so
// they can't shadow a real page.
export const PUBLIC_EXACT = [
  "/",
  "/robots.txt",
  "/sitemap.xml",
  "/manifest.webmanifest",
  "/opengraph-image",
  // llms.txt (app/llms.txt/route.ts): without this, an anonymous request —
  // which is every AI crawler and every browser that never logged in — got
  // 307'd to /login instead of the file, silently defeating the whole point.
  "/llms.txt",
  // RFC 9116, the contact for security reports (app/.well-known/security.txt).
  "/.well-known/security.txt",
] as const;

export function isAppPath(pathname: string): boolean {
  return APP_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}
