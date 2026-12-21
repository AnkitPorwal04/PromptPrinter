import "server-only";

// supabase-js does not throw on an error; it returns `{ data: null, error }`. Whoever reads only `data` treats a database glitch as
// "there is nothing" (no plan, no own key, no conversation, no project), and the glitch becomes a wrong business decision: a
// refusal, a bill on the server key, a split-off chat. Reads whose absence means something therefore check the error (orThrow);
// the route then answers 503 and returns its reservations. tests/guards/db-read-errors.test.ts pins that no read leaves the error
// unread, except the justified exceptions there.

export class DatabaseReadError extends Error {
  constructor(what: string, cause: unknown) {
    super(`database read failed: ${what}`, { cause });
    this.name = "DatabaseReadError";
  }
}

/** Returns the result or throws DatabaseReadError if the query returned an error. */
export function orThrow<T extends { error: { message: string } | null }>(result: T, what: string): T {
  if (result.error) throw new DatabaseReadError(what, result.error);
  return result;
}
