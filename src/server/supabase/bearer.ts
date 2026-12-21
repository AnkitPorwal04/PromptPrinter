import "server-only";

/**
 * The token from `Authorization: Bearer …`. `null` if the request does not use this scheme (no header or another scheme such as
 * Basic); an empty string if the header says Bearer and no token follows. The difference matters: whoever says Bearer is never
 * served with their cookie (createClientForRequest), so an empty or broken token ends in 401.
 */
export function bearerToken(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const match = /^bearer(?:\s+(.*))?$/i.exec(header.trim());
  if (!match) return null;
  return (match[1] ?? "").trim();
}
