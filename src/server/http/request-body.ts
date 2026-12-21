import "server-only";

import { readCappedStream } from "@/server/http/capped-stream";
import {
  MAX_ASSISTANT_MESSAGE_CHARS,
  MAX_ATTACHMENTS_REQUEST_BYTES,
  MAX_TRANSCRIPT_MESSAGES,
} from "@/shared/lib/chat-limits";

// Bounded JSON body reading for the API routes.
//
// Next.js App Router route handlers have NO default body size limit — the old
// `api.bodyParser.sizeLimit` was a Pages Router option and does not apply here.
// Every route used to call `await req.json()` as its first statement, which
// buffered and parsed the entire payload before the session check ran. That
// gave an UNAUTHENTICATED caller a cheap memory/CPU primitive: post a huge
// body, have the server parse all of it, and only then receive a 401. The
// rate limiter did not help either, since it also runs after parsing.
//
// Two changes together close it: the routes now authenticate first (see each
// route's own ordering), and the read itself is bounded here.
//
// `content-length` is checked first because it is free, but it is client-
// supplied and therefore not trusted — the streaming read below is the
// authoritative bound, and it is what stops a chunked request that lies about
// (or omits) its length. Das Lesen selbst macht readCappedStream (capped-stream.ts).

/** The request body exceeded the route's ceiling. Maps to HTTP 413. */
export class RequestBodyTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`request body exceeds ${maxBytes} bytes`);
    this.name = "RequestBodyTooLargeError";
  }
}

/** The body was absent or not valid JSON. Maps to HTTP 400. */
export class InvalidJsonBodyError extends Error {
  constructor() {
    super("request body is not valid JSON");
    this.name = "InvalidJsonBodyError";
  }
}

/**
 * Ceiling for /api/chat, derived from the request contract rather than picked:
 * the schema accepts at most MAX_TRANSCRIPT_MESSAGES entries, each at most
 * MAX_ASSISTANT_MESSAGE_CHARS long, and a UTF-8 character is at most 4 bytes.
 * 24 x 40000 x 4 = 3.84 MB. On top of that, the newest message may carry
 * attachments (chat-limits.ts): MAX_ATTACHMENTS_REQUEST_BYTES of raw bytes
 * travel as Base64 (4/3 as long) plus a little JSON around them. Together
 * that is every request the schema itself would accept — including a
 * pathological all-astral-plane one — and nothing beyond it. Raising either
 * chat limit has to raise this with it.
 *
 * Realistic traffic sits far below: the client trims to MAX_TRANSCRIPT_MESSAGES
 * before sending (chat.tsx), and a real reply is bounded by the provider's
 * ~6144 output tokens, so a typical full transcript is tens of KB. The ceiling
 * that actually binds in production is the platform's: Vercel rejects function
 * request bodies above 4.5 MB before this code runs, which is why the
 * attachment cap is 2 MB raw and not more.
 */
export const MAX_CHAT_BODY_BYTES =
  4 * 1024 * 1024 + Math.ceil((MAX_ATTACHMENTS_REQUEST_BYTES * 4) / 3) + 64 * 1024;

/**
 * Ceiling for the small-JSON routes (/api/projects, /api/settings/api-key).
 * Their schemas top out at a few hundred characters across all fields, so 16 KB
 * is already three orders of magnitude of headroom.
 */
export const MAX_SMALL_BODY_BYTES = 16 * 1024;

/**
 * The largest body chatRequestSchema could still legitimately accept, in bytes.
 * Exported so request-body.test.ts can assert MAX_CHAT_BODY_BYTES stays above
 * it — the invariant belongs in a test rather than a module-level throw, which
 * would turn a limit change into a failure at import time.
 */
export const maxLegitimateChatBodyBytes = () =>
  MAX_TRANSCRIPT_MESSAGES * MAX_ASSISTANT_MESSAGE_CHARS * 4 +
  Math.ceil((MAX_ATTACHMENTS_REQUEST_BYTES * 4) / 3);

/**
 * Reads a request body as text, refusing anything past `maxBytes`. readJsonBody
 * (below) parses on top of it.
 */
export async function readCappedText(req: Request, maxBytes: number): Promise<string> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new RequestBodyTooLargeError(maxBytes);
  }

  if (!req.body) throw new InvalidJsonBodyError();

  return readCappedStream(req.body, maxBytes, () => new RequestBodyTooLargeError(maxBytes));
}

/**
 * Reads and JSON-parses a request body, refusing anything past `maxBytes`.
 *
 * Throws RequestBodyTooLargeError or InvalidJsonBodyError; callers map those to
 * 413 and 400 respectively. Never returns a partially-read body.
 */
export async function readJsonBody(req: Request, maxBytes: number): Promise<unknown> {
  const text = await readCappedText(req, maxBytes);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new InvalidJsonBodyError();
  }
}
