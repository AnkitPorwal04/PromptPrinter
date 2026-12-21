import "server-only";

import { cleanClientName } from "@/server/cli-login/codes";
import { clientIp } from "@/server/security/rate-limit";

// Where a device-code login comes from. The approval page shows it to the user so they recognise a foreign request (RFC 8628,
// section 5.4). The device name alone does not help: the requester picks it themselves.

export type RequestContext = { ip: string | null; location: string | null; userAgent: string | null };

const MAX_USER_AGENT_CHARS = 120;

/** Vercel sets the header URL-encoded. A broken value is no place. */
function decoded(value: string | null): string | null {
  if (!value) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/**
 * City and country are only in trustworthy headers on Vercel: elsewhere the caller sends them itself and could show the
 * user an arbitrary place. Only approximate, and without a request to another service.
 */
function coarseLocation(req: Request): string | null {
  if (!process.env.VERCEL) return null;
  const parts = [req.headers.get("x-vercel-ip-city"), req.headers.get("x-vercel-ip-country")]
    .map(decoded)
    .filter((part): part is string => Boolean(part));
  return cleanClientName(parts.join(", ")) || null;
}

/** Address, approximate place and program of a request, cleaned like the device name: none of it is verified. */
export function requestContext(req: Request): RequestContext {
  const ip = clientIp(req);
  return {
    ip: ip === "unknown" ? null : ip.slice(0, 64),
    location: coarseLocation(req),
    userAgent: cleanClientName(req.headers.get("user-agent") ?? undefined).slice(0, MAX_USER_AGENT_CHARS) || null,
  };
}
