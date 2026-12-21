import { vi } from "vitest";

/**
 * Reproduction of a Supabase query builder for tests.
 * The real builder is both *chainable* and *thenable*: every `.eq()` returns the builder, and only the `await` executes the query.
 * A mock that resolves `.eq()` directly to a result holds therefore only as long as the production code appends exactly one
 * `.eq()`: the second then throws "eq is not a function".
 * Exactly that happened when the mutations got `.eq("user_id", …)` next to `.eq("id", …)` (CLAUDE.md's defense-in-depth standard).
 * The helper reproduces the chain to any depth, so another filter term forces no mock update in five files.
 * `calls` collects the filters, so a test can check that it really narrowed by owner, not only that the call doesn't crash.
 */
export type QueryChain<T> = {
  eq: ReturnType<typeof vi.fn>;
  /** All `.eq()` calls of this chain, in order: `[column, value]`. */
  calls: [string, unknown][];
  then: (resolve: (value: T) => unknown) => Promise<unknown>;
};

export function queryChain<T>(result: T): QueryChain<T> {
  const calls: [string, unknown][] = [];
  const chain: QueryChain<T> = {
    eq: vi.fn((column: string, value: unknown) => {
      calls.push([column, value]);
      return chain;
    }),
    calls,
    then: (resolve) => Promise.resolve(result).then(resolve),
  };
  return chain;
}

/** Shorthand for the most frequent expectation: the write went through. */
export const okWrite = () => queryChain({ error: null });

/** Shorthand for the error path. */
export const failedWrite = (message = "fail") => queryChain({ error: { message } });
