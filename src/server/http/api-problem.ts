import "server-only";

import { NextResponse } from "next/server";

// RFC 7807-ish error body, shared by every API route instead of each one
// carrying its own copy, two near-identical copies (chat + generate) had
// already drifted (chat was missing 401/404, generate was missing 502)
// before this existed. One status→title map, used everywhere.
const STATUS_TITLES: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  410: "Gone",
  413: "Payload Too Large",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
};

export function problem(status: number, detail: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json(
    {
      type: "about:blank",
      title: STATUS_TITLES[status] ?? "Error",
      status,
      detail,
      ...extra,
    },
    { status, headers: { "content-type": "application/problem+json" } }
  );
}

/**
 * The refusal of a rate limit (server/security/rate-limit.ts): 429 with `kind: "rate_limited"` and the wait in seconds, as
 * field `retryAfter` (chat and terminal app read it) and as the Retry-After header.
 */
export function rateLimitedProblem(detail: string, { resetAt }: { resetAt: number }) {
  const retryAfter = Math.ceil((resetAt - Date.now()) / 1000);
  const response = problem(429, detail, { kind: "rate_limited", retryAfter });
  // The header allows no negative number, e.g. if the counter's clock runs slow.
  response.headers.set("retry-after", String(Math.max(0, retryAfter)));
  return response;
}
