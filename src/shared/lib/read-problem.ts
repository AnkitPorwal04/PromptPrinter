// How the browser reads the answers of its own API routes and which text a person sees on failure. The routes answer with
// problem+json and a translated `detail` (server/http/api-problem.ts). Everything else, the HTML page of a timeout or proxy and the
// browser's own messages ("Failed to fetch", "Unexpected token '<' ... is not valid JSON"), is neither translated nor written for
// humans. So nobody shows `error.message`, but the result of failureText.

/** An error whose message is written for humans (from the route or the dictionary). */
export class UserError extends Error {
  constructor(
    message: string,
    /** The kind of rejection (`kind`), such as "unknownProvider". */
    readonly kind: string | null = null,
    /** The code of the rejection (`code`), such as "reauth_required". */
    readonly code: string | null = null
  ) {
    super(message);
  }
}

// application/json and every variant of it (application/problem+json).
const JSON_TYPE = /^application\/(?:[\w.-]+\+)?json\s*(?:;|$)/i;

/** A response's body if it is JSON; otherwise null (error page, empty or truncated body). */
export async function readJson<T = Record<string, unknown>>(res: Response): Promise<T | null> {
  if (!JSON_TYPE.test(res.headers.get("content-type") ?? "")) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** A rejected request as an error: with the route's `detail`, without one with the fallback text. */
export async function readProblem(res: Response, fallback: string): Promise<UserError> {
  const body = await readJson<Record<string, unknown>>(res);
  const field = (name: string) => {
    const value = body?.[name];
    return typeof value === "string" && value ? value : null;
  };
  return new UserError(field("detail") ?? fallback, field("kind"), field("code"));
}

/**
 * The text for a failure. A UserError's message stays. Without a connection `fetch` throws a TypeError, which becomes the network
 * text. Everything else, also a SyntaxError, gets the action's fallback text.
 */
export function failureText(error: unknown, texts: { network: string; fallback: string }): string {
  if (error instanceof UserError) return error.message;
  return error instanceof TypeError ? texts.network : texts.fallback;
}
