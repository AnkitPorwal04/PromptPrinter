import type { NextConfig } from "next";

// Baseline security headers, applied to every response. Content-Security-Policy
// is deliberately NOT here: it needs a per-request nonce (next-themes' anti-flash
// inline script, Next's own hydration scripts), which this static headers()
// config can't produce. See src/proxy.ts + src/server/security/csp.ts instead.
const securityHeaders = [
  // Force HTTPS for two years incl. subdomains. Ignored over plain http (dev),
  // so it only ever hardens production. No `preload` — that's an irreversible
  // external commitment (hstspreload.org); add it deliberately later if wanted.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  // Nothing here is meant to be framed → block clickjacking outright.
  { key: "X-Frame-Options", value: "DENY" },
  // Stop browsers from MIME-sniffing a response into a different content type.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Send the origin (not the full path) on cross-origin navigations.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Drop powerful features the app never uses, and opt out of Topics.
  //
  // `microphone=(self)` rather than `()`: voice mode (voice-bar.tsx) calls
  // getUserMedia, and an empty allowlist denies the feature to EVERY origin
  // including this one — the promise rejects with NotAllowedError before the
  // browser ever shows a permission prompt, which looks exactly like the user
  // having blocked the mic and can't be recovered from in the UI. `(self)`
  // keeps it available to this origin only; embedded third-party frames still
  // can't reach it, which is what the header was protecting against.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(self), geolocation=(), browsing-topics=()",
  },
  // Sever the opener relationship with any cross-origin window, which closes
  // the window-reference side channels (XS-Leaks, and the popup half of
  // tabnabbing) that X-Frame-Options does not cover — that one only handles
  // being framed, not being opened by or opening someone.
  //
  // `same-origin` is safe here specifically because nothing in this app uses a
  // popup: OAuth is a full-page redirect (oauth-buttons.tsx passes `redirectTo`
  // and never skipBrowserRedirect), there is no window.open or postMessage
  // anywhere in src/, and the one target="_blank" (external links inside a
  // chat reply) already carries rel="noreferrer". Turnstile is unaffected —
  // it renders in an iframe, and COOP governs openers, not frames.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // Adobe's cross-domain policy files are a legacy surface this app has no use
  // for; the header stops a crossdomain.xml from ever being honoured.
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
];

// Die deutschen Adressen der Website und ihre englischen Nachfolger, [alt, neu].
export const GERMAN_PATHS: readonly (readonly [string, string])[] = [
  ["/geteilt/:token", "/shared/:token"],
  ["/kontakt", "/contact"],
  ["/ueber", "/about"],
  ["/vergleich", "/compare"],
  ["/vergleich/chatgpt-oder-claude-direkt-fragen", "/compare/ask-chatgpt-or-claude-directly"],
  ["/vergleich/prompt-vorlagen", "/compare/prompt-templates"],
  ["/vergleich/direkt-in-die-ki-tippen", "/compare/type-straight-into-the-ai"],
  // Der Vorgänger von direkt-in-die-ki-tippen, umbenannt mit der Neuausrichtung auf jede KI (Changelog).
  ["/vergleich/direkt-im-bau-tool-prompten", "/compare/type-straight-into-the-ai"],
  ["/vergleich/prompt-verbessern-lassen", "/compare/prompt-improver"],
  ["/aufgaben", "/tasks"],
  ["/aufgaben/brief-schreiben-lassen", "/tasks/write-a-letter"],
  ["/aufgaben/webseite-bauen-lassen", "/tasks/build-a-website"],
  ["/aufgaben/datenbank-entwerfen-lassen", "/tasks/design-a-database"],
  ["/aufgaben/sicherheitspruefung-vorbereiten", "/tasks/prepare-a-security-review"],
  ["/aufgaben/lernplan-erstellen-lassen", "/tasks/create-a-study-plan"],
  ["/docs/erste-schritte", "/docs/getting-started"],
  ["/docs/chat-mit-finn", "/docs/chat-with-finn"],
  ["/docs/der-fertige-prompt", "/docs/the-finished-prompt"],
  ["/docs/projekte", "/docs/projects"],
  ["/docs/dateien", "/docs/files"],
  ["/docs/ergebnisse", "/docs/saved-prompts"],
  ["/docs/eigene-api-keys", "/docs/api-keys"],
  ["/docs/plaene-und-limits", "/docs/plans-and-limits"],
  ["/docs/konto-und-daten", "/docs/account-and-data"],
  ["/docs/terminal-anmeldung", "/docs/terminal-and-mcp"],
  ["/docs/tastenkuerzel", "/docs/keyboard-shortcuts"],
  ["/docs/selbst-betreiben", "/docs/self-hosting"],
  ["/agb", "/terms"],
  ["/datenschutz", "/privacy"],
  ["/impressum", "/legal-notice"],
  ["/nutzungsrichtlinie", "/acceptable-use"],
  ["/login/zweiter-faktor", "/login/second-factor"],
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Der Browser-Test-Server (e2e/support/env.ts) läuft im Dev-Modus. Dessen Dev-Anzeige klappt bei jedem Hinweis links
  // unten auf und deckt das Kontomenü ab: Playwright fände den Knopf nie "stabil". Nur für diesen Server aus, jede
  // andere Entwicklung behält sie. Das Fehlerfenster zu einem `console.error` schaltet das nicht ab.
  devIndicators: process.env.PP_E2E === "1" ? false : undefined,
  // "standalone" is what the Dockerfile's runner stage copies (.next/standalone
  // + server.js, see Dockerfile). Vercel's own build pipeline neither needs nor
  // benefits from it — it always builds its own optimized Function output
  // regardless of this setting — and skipping it there avoids output file
  // tracing having to run at all on that path. `VERCEL` is a system env var
  // Vercel sets on every build (never set locally or in the Docker image), so
  // this is a no-op everywhere except Vercel's own build.
  output: process.env.VERCEL ? undefined : "standalone",
  // Polling nur, wenn WATCHPACK_POLLING gesetzt ist, also im Dev-Container (webpack, siehe Dockerfile): dessen
  // Bind-Mount unter Windows meldet keine Dateiänderungen. Turbopack beachtet die Option nicht.
  watchOptions:
    process.env.WATCHPACK_POLLING === "true" ? { pollIntervalMs: 1000 } : undefined,
  // Bewusst keine `images.remotePatterns`: next/image lädt nur eigene Bilder aus /public/mascot, so verarbeitet
  // der Bildoptimierer (sharp) keine fremden Bytes. Auch die CSP (server/security/csp.ts) kennt keine fremden Bildhosts.
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Alte öffentliche Adressen bleiben erreichbar. Diese Umleitungen laufen vor dem Proxy, die Auth-Prüfung
  // sieht die Pfade also nicht. /admin ist heute ein Abschnitt von /usage, sichtbar nur für is_admin.
  //
  // PromptPrinter kostet nichts, es gibt keine Preise, keine Rückerstattung und keine Abrechnung: wer eine alte
  // Preisseite verlinkt hat, landet bei /open-source, die Rückerstattung bei den Nutzungsbedingungen, Abrechnung und
  // Tarife der App bei /usage.
  //
  // Die Website ist englisch, ihre Adressen auch. Die deutschen Adressen standen in Suchtreffern, Mails, geteilten
  // Links und Lesezeichen und leiten deshalb dauerhaft auf die englischen (GERMAN_PATHS, die Liste prüft
  // tests/guards/redirects.test.ts). Next reicht die Query weiter: /login/zweiter-faktor?next=/cli kommt mit next an.
  async redirects() {
    return [
      { source: "/features", destination: "/#features", permanent: true },
      { source: "/admin/:path*", destination: "/usage", permanent: true },
      { source: "/pricing", destination: "/open-source", permanent: true },
      { source: "/pro-bald", destination: "/open-source", permanent: true },
      { source: "/rueckerstattung", destination: "/terms", permanent: true },
      { source: "/billing", destination: "/usage", permanent: true },
      { source: "/billing/:path*", destination: "/usage", permanent: true },
      { source: "/plans", destination: "/usage", permanent: true },
      { source: "/plans/:path*", destination: "/usage", permanent: true },
      ...GERMAN_PATHS.map(([source, destination]) => ({ source, destination, permanent: true })),
    ];
  },
};

export default nextConfig;
