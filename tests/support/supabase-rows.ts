/**
 * A Supabase client over fixed rows, without RLS: a query delivers every row its own filters let through, like a database whose
 * policy is too wide. So a test shows whether a page narrows to the account itself (CLAUDE.md: RLS and additionally
 * `.eq("user_id", …)`) instead of relying on the policy alone.
 * Reproduced is what the pages read with it: `select`, `eq`, `is`, `order` (without effect on the order), `limit`, `maybeSingle`
 * and the `await` on the chain. `reads` records per query the table and its filters.
 */
export type Row = Record<string, unknown>;
export type Filter = [operator: "eq" | "is", column: string, value: unknown];
export type Read = { table: string; filters: Filter[] };

export function rowsClient(tables: Record<string, Row[]>) {
  const reads: Read[] = [];
  return {
    reads,
    from(table: string) {
      const filters: Filter[] = [];
      let take = Number.POSITIVE_INFINITY;
      reads.push({ table, filters });
      const rows = () =>
        (tables[table] ?? []).filter((row) => filters.every(([, column, value]) => row[column] === value)).slice(0, take);
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => {
          filters.push(["eq", column, value]);
          return chain;
        },
        is: (column: string, value: unknown) => {
          filters.push(["is", column, value]);
          return chain;
        },
        order: () => chain,
        limit: (count: number) => {
          take = count;
          return chain;
        },
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then: <T, E = never>(
          resolve: (value: { data: Row[]; error: null }) => T,
          reject?: (reason: unknown) => E
        ) => Promise.resolve({ data: rows(), error: null }).then(resolve, reject),
      };
      return chain;
    },
  };
}
