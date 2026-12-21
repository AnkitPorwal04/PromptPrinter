import "server-only";

/**
 * Single-instance operation: an own installation in ONE process (`npm start`, `npm run dev`, the Docker image) that the operator
 * switches on explicitly with `SELF_HOSTED=1` (docs/SETUP.md, "Self-hosting"). Only here:
 *
 * - Upstash is not required; the rate limit counts in the process's memory (server/security/rate-limit.ts). In one process that is
 *   a real limit; across several instances it would not be.
 * - The operator's model endpoint (`LLM_BASE_URL`) may sit on the machine itself or in the own network and speak http
 *   (server/security/url-safety.ts). Endpoints users enter themselves (BYOK) never.
 * - A turn on this endpoint costs the operator nothing per call: it does not count against plan and free allowance
 *   (server/model-call.ts, selfHostedEndpointActive in llm/config.ts). Hourly limit and daily budget stay.
 *
 * On Vercel the switch never applies: many instances run there, a limiter in memory limits nothing, and promptprinter.app must not
 * get looser through a wrongly set variable. `assertEnv` (server/env.ts) aborts the start there instead of quietly ignoring the
 * value.
 */
export function isSelfHosted(env: Record<string, string | undefined> = process.env): boolean {
  return env.SELF_HOSTED?.trim() === "1" && !env.VERCEL?.trim();
}

/** `SELF_HOSTED=1` on Vercel: a contradiction the start reports (server/env.ts). */
export function hasSelfHostedOnVercel(env: Record<string, string | undefined> = process.env): boolean {
  return env.SELF_HOSTED?.trim() === "1" && Boolean(env.VERCEL?.trim());
}
