import "server-only";

import { problem } from "@/server/http/api-problem";
import { MAX_SMALL_BODY_BYTES, RequestBodyTooLargeError, readJsonBody } from "@/server/http/request-body";
import { invalidJsonProblem, validationProblem } from "@/server/http/validation-problem";
import type { z } from "@/shared/lib/zod";
import type { Messages } from "@/shared/i18n/messages/de";

// The start of every route with a JSON body: read bounded, then validate. Both return EITHER the value OR the finished
// refusal, and the route answers with it at once (like the steps in api/chat/). What has to come before reading, session or
// rate limit, each route decides itself and only then calls.

type ApiMessages = Messages["api"];

/** The texts of the two refusals when reading. */
export type BodyTexts = { tooLarge: string; unreadable: string };

/**
 * The parsed body, or the refusal: 413 above `maxBytes`, 400 for anything that is not readable JSON. For routes that
 * validate their input themselves and reject differently than validationProblem.
 */
export async function readBody(
  req: Request,
  m: BodyTexts,
  maxBytes: number = MAX_SMALL_BODY_BYTES
): Promise<{ body: unknown } | Response> {
  try {
    return { body: await readJsonBody(req, maxBytes) };
  } catch (err) {
    if (err instanceof RequestBodyTooLargeError) return problem(413, m.tooLarge);
    return invalidJsonProblem(m);
  }
}

/** readBody with a schema: a rejected input gets 400 with field and `issues` (validationProblem). */
export async function readValidatedBody<Schema extends z.ZodType>(
  req: Request,
  schema: Schema,
  m: ApiMessages,
  maxBytes: number = MAX_SMALL_BODY_BYTES
): Promise<{ data: z.output<Schema> } | Response> {
  const read = await readBody(req, m, maxBytes);
  if (read instanceof Response) return read;
  const parsed = schema.safeParse(read.body);
  if (!parsed.success) return validationProblem(m, parsed.error.issues);
  return { data: parsed.data };
}
