import "server-only";

import { logEvent, redactContext, type LogContext } from "@/shared/lib/observability";

// Security-relevant events as a structured log line: sign-in, sign-up, reset, rejections. They show an attack pattern and let an
// incident be reconstructed as long as the log lasts. Vercel Hobby keeps it for an hour (docs/SETUP.md, "Security log"). What has
// to stay longer is written by server/security/security-events.ts.
//
// Only the account's id, never an address, key or content. redactContext checks the field names; the values are checked here too,
// because a harmlessly named field can carry an error message with an address.

const ADDRESS_IN_TEXT = /\S+@\S+/g;
const KEY_IN_TEXT = /\b(?:sk-[\w-]{6,}|AIza[\w-]{6,}|eyJ[\w-]{6,}\.[\w-]+\.[\w-]+)/g;

function scrubValues(context: LogContext): LogContext {
  return Object.fromEntries(
    Object.entries(context).map(([key, value]) => {
      if (typeof value === "string") {
        return [key, value.replace(ADDRESS_IN_TEXT, "[adresse]").replace(KEY_IN_TEXT, "[schluessel]")];
      }
      if (value && typeof value === "object") return [key, scrubValues(value as LogContext)];
      return [key, value];
    })
  );
}

/** What of a context may go into the log: fields redacted, addresses and keys removed from the values. */
export function safeSecurityContext(context: LogContext): LogContext {
  return scrubValues(redactContext(context));
}

/** An event that belongs only in the log. */
export function logSecurityEvent(event: string, context: LogContext = {}): void {
  logEvent(event, safeSecurityContext(context));
}

/**
 * Rejections come in waves: a crawler without a session, a script trying foreign ids. Every tenth is enough to see the pattern,
 * and `sampleRate` in the line allows extrapolating.
 */
export const DENIAL_SAMPLE_RATE = 0.1;

function logSampled(event: string, context: LogContext, random: () => number): void {
  if (random() >= DENIAL_SAMPLE_RATE) return;
  logSecurityEvent(event, { ...context, sampleRate: DENIAL_SAMPLE_RATE });
}

/**
 * Records a rejected request (401, 403, 404 on a foreign id, 403 at a limit with a `reason`, such as `attachment_storage` or
 * `project_limit`) and returns the response unchanged: `return denied("projects", problem(401, …))`. `context` carries what the
 * route already knows, such as the account's id.
 */
export function denied<T extends Response>(
  route: string,
  response: T,
  context: LogContext = {},
  random: () => number = Math.random
): T {
  logSampled("access.denied", { route, status: response.status, ...context }, random);
  return response;
}

/**
 * Records a rejection by the rate limiter. The key is `<scope>:u:<account>` or `<scope>:ip:<address>` (rateLimitKey): the address
 * stays out, the id of a signed-in account is included.
 */
export function logRateLimited(key: string, random: () => number = Math.random): void {
  const [scope, kind, id] = key.split(":");
  logSampled("rate_limit.rejected", { scope, ...(kind === "u" && id ? { userId: id } : {}) }, random);
}
