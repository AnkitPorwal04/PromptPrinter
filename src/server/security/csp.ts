import "server-only";

import { thirdPartiesFor, type ThirdParties } from "@/shared/lib/third-party-paths";

// Content-Security-Policy for every response. The chat renders third-party markdown via react-markdown, which never emits raw
// HTML (no rehype-raw, no dangerouslySetInnerHTML), so there is no known injection path, but a CSP is the standard second layer.
//
// Trusted origins beyond 'self':
// - challenges.cloudflare.com: Turnstile captcha, loaded as an external <script src> (shared/ui/turnstile-widget.tsx) plus its
//   iframe challenge overlay.
// - the Supabase project origin: the browser client talks to it directly (auth, storage, PostgREST), and the previews of chat
//   attachments are signed URLs on this origin (img-src). No other image host is listed: no code shows an image from anywhere
//   else, and every host in the list is a place a smuggled-in markup hole could load from. Every LLM provider call (Z.ai, Gemini,
//   BYOK Anthropic/OpenAI/custom) happens server-side, so none needs a connect-src entry.
//
// Two variants, not one:
// `buildCsp(nonce)` needs a PER-REQUEST nonce, which only `(app)/layout.tsx` reads via `headers()` and passes on. Reading
// `headers()` in the root layout would make the WHOLE route tree dynamic, so the public pages (landing, `/open-source`, `/login`,
// `/signup`, `/terms`, `/docs/*`) are static, and nothing there threads a nonce to Next's own hydration scripts. The strict
// nonce-only policy therefore must not go on EVERY response: Next's own `<script>` tags (carrying the serialized Server
// Component data) have no matching nonce there, the CSP blocked them, and React never hydrated: an empty page plus a repeating
// "Connection closed" from Turnstile's own script, whose channel never opens because the React tree around it never finishes.
//
// `buildStaticCsp()` is for exactly these routes: no nonce, `'unsafe-inline'` in `script-src` instead. That is acceptable
// because none of these pages ever renders third-party content or user HTML (that is an (app)-only risk, see above). A browser
// ignores `'unsafe-inline'` anyway as soon as ANY nonce/hash is in the same directive, so the two policies can never weaken each
// other as long as `buildStaticCsp()` never contains a nonce token. Next's docs confirm this limit: a nonce-based CSP is
// fundamentally incompatible with statically generated pages, because a nonce must be unique per request and a static page has
// no request.
//
// The proxy (src/proxy.ts) picks one by `isAppPath(pathname)` (shared/lib/app-routes.ts, the single source for "is this an
// (app) route"). Not by `requiresSession()`: that also matches every dead address, whose static 404 page would not hydrate
// under the nonce policy for the same reason.

// Third parties only where a page really includes them.
//
// The policy for static pages cannot do without `'unsafe-inline'` (see above: Next's own inline scripts carry no nonce, and a
// hash per build and page is not feasible with static pages). That can't be argued away, but its effect can be limited:
//
// 1. Cloudflare Turnstile appears only in the policy of the routes that load it. On /terms, in the help and on the landing page
//    an injected script would otherwise get one more foreign host to load from, without the page ever needing it. A route gets
//    only what it includes (`thirdPartiesFor`).
// 2. `script-src-attr 'none'` blocks inline event handlers (`onerror=`, `onclick=`): the usual way to turn an HTML injection
//    into code, which `'unsafe-inline'` in `script-src` would otherwise allow. React attaches handlers with addEventListener,
//    and so does Turnstile (checked: no inline handler in its source). `<script>` blocks stay allowed; that is the limit this
//    variant does not cross.
// The path lists (`thirdPartiesFor`) live in shared/lib/third-party-paths.ts because the browser needs them too: the policy
// belongs to the document, and a page change without reload keeps the first page's policy
// (shared/providers/fresh-document-for-third-parties.tsx then reloads).
export { thirdPartiesFor, type ThirdParties };

const NO_THIRD_PARTIES: ThirdParties = { turnstile: false };

const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

/** Next.js dev mode (webpack, not Turbopack) uses eval() for Fast Refresh's source maps. */
function devEvalSource(): string {
  return process.env.NODE_ENV !== "production" ? "'unsafe-eval'" : "";
}

function supabaseOrigin(): string {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return supabaseUrl ? new URL(supabaseUrl).origin : "";
}

/** Everything except `script-src`, identical for both variants. */
function sharedDirectives(scriptSrc: string, parties: ThirdParties): string[] {
  const connectSrc = ["'self'", parties.turnstile ? TURNSTILE_ORIGIN : "", supabaseOrigin()]
    .filter(Boolean)
    .join(" ");
  // Without an included third party `frame-src` is not left empty (a missing directive falls back to default-src, i.e. 'self')
  // but explicitly set to 'none'.
  const frameSrc = parties.turnstile ? TURNSTILE_ORIGIN : "'none'";
  // The Supabase origin carries the previews of chat attachments (signed addresses, features/chat/lib/attachment-store.ts); without
  // the entry the browser would block every attached photo. Otherwise only own images and data: URLs.
  const imgSrc = ["'self'", "data:", supabaseOrigin()].filter(Boolean).join(" ");

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    // There are no inline event handlers in this app (see above), and they are the usual way to turn an HTML injection into code,
    // even where `script-src` itself carries `'unsafe-inline'`.
    "script-src-attr 'none'",
    // Tailwind/Framer Motion set inline `style` attributes at runtime;
    // limiting this further isn't practical without breaking layout.
    "style-src 'self' 'unsafe-inline'",
    `img-src ${imgSrc}`,
    "font-src 'self'",
    `connect-src ${connectSrc}`,
    `frame-src ${frameSrc}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ];
}

/**
 * For `(app)/*`: dynamic, `headers()` threads the nonce through to next-themes.
 *
 * `parties` names the third parties the page includes (`thirdPartiesFor`). Without it the page gets none: safe as the default,
 * and a page that needs one notices at once (the captcha does not load).
 */
export function buildCsp(nonce: string, parties: ThirdParties = NO_THIRD_PARTIES): string {
  const scriptSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    parties.turnstile ? TURNSTILE_ORIGIN : "",
    devEvalSource(),
  ]
    .filter(Boolean)
    .join(" ");

  return sharedDirectives(scriptSrc, parties).join("; ");
}

/**
 * For every route outside `(app)/*`: marketing, auth, legal, docs.
 *
 * No nonce (see the comment above on why none would arrive), `'unsafe-inline'` in `script-src` instead. Acceptable here because
 * none of these pages renders user or third-party content as HTML. The effect is limited by `script-src-attr 'none'` and by only
 * allowing the routes the third parties they include (`thirdPartiesFor`).
 *
 * This deliberately covers `/login`, `/signup` and `/reset-password` too, although they take passwords (#238, measured in the
 * issue): the nonce policy turns every request into a function instead of a finished page, doubles to triples the local time to
 * first byte and the HTML of `/login` and `/signup`, and only helps together with a script injection that does not exist there.
 * Decide anew as soon as one of the three pages renders foreign content as HTML or Next offers stable hashes for the inline
 * scripts of static pages.
 */
export function buildStaticCsp(parties: ThirdParties = NO_THIRD_PARTIES): string {
  const scriptSrc = [
    "'self'",
    parties.turnstile ? TURNSTILE_ORIGIN : "",
    "'unsafe-inline'",
    devEvalSource(),
  ]
    .filter(Boolean)
    .join(" ");

  return sharedDirectives(scriptSrc, parties).join("; ");
}
