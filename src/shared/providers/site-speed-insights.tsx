import { SpeedInsightsClient } from "./speed-insights-client";

/**
 * Vercel Speed Insights: measures the load times (web vitals) of real visitors, only in a production build on Vercel
 * (`measuresSpeed`).
 *
 * - **Only on Vercel.** The script lies under `/_vercel/speed-insights/…`, and only Vercel provides this path. On a self-run
 *   installation (`npm start`, the Docker image, docs/SETUP.md "Self-hosting") it would be a 404 per page with a console message,
 *   and nothing would be measured there anyway. Vercel sets `VERCEL=1` at build and at runtime; the same variable separates Vercel
 *   from single operation in server/self-hosted.ts and server/security/rate-limit.ts.
 * - **Only in the production build.** In development the package loads a debug script from `va.vercel-scripts.com`, and our CSP
 *   rightly blocks it (`script-src` knows no foreign host). Preview deployments on Vercel are production builds, so the
 *   measurement is mounted there.
 *
 * The decision is made here, in a server component: `process.env.VERCEL` doesn't reach the browser (only `NEXT_PUBLIC_*` is baked
 * in). The build renders public pages, so the environment at build time applies there, the app renders at runtime; on Vercel
 * `VERCEL` is set in both, on a self-run installation in neither. Reading an environment variable doesn't make a page dynamic
 * (only `headers()`/`cookies()` would), see tests/guards/static-public-pages.test.ts.
 *
 * No CSP entry needed: the script comes from our own address (`'self'`), the measurements go back to the same origin
 * (`connect-src 'self'`). Whoever sets `scriptSrc` or `endpoint` to a foreign host must update `csp.ts` too.
 */
export function SiteSpeedInsights() {
  return measuresSpeed() ? <SpeedInsightsClient /> : null;
}

/** Does this environment measure? Only a production build on Vercel. */
export function measuresSpeed(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV === "production" && Boolean(env.VERCEL?.trim());
}
