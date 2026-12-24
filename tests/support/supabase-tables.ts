/**
 * A Supabase client over fixed rows, without RLS, with the part of the query language the pages and server modules read: `select`
 * (also `{ count: "exact", head: true }`), `eq`, `is`, `gte`, `ilike`, `order`, `limit`, `range`, `maybeSingle`, `rpc` and the `await` on
 * the chain. It filters, sorts, caps and counts like PostgREST, so `count` counts all matching rows regardless of `limit` and
 * `range`, and a row carries only the columns `select` names: a forgotten column is missing in the test too. Because no policy
 * takes part, a test shows whether a query narrows to the account itself. `errors` lets a table or function answer with an error,
 * like supabase-js: `data` and `count` are null, nothing is thrown. `reads` records per query what was asked.
 * Whoever needs only simple row queries takes supabase-rows.ts.
 */
export type Row = Record<string, unknown>;
export type Filter = [operator: "eq" | "is" | "gte" | "ilike", column: string, value: unknown];

/** LIKE without case, the way PostgREST passes it on: a star becomes `%`, a backslash takes the next character literally. */
function ilike(text: string, pattern: string): boolean {
  const source = pattern
    .replaceAll("*", "%")
    .replace(/\\([^])|[%_]|[.*+?^${}()|[\]\\]/g, (token: string, literal?: string) => {
      if (literal !== undefined) return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return token === "%" ? "[^]*" : token === "_" ? "[^]" : `\\${token}`;
    });
  return new RegExp(`^${source}$`, "iu").test(text);
}

/** A column, or a text in a JSON column (`outputs->>title`), null if it is missing there. */
function valueOf(row: Row, column: string): unknown {
  const [name, key] = column.split("->>");
  return key === undefined ? row[name] : ((row[name] as Row | null)?.[key] ?? null);
}

const matches = (row: Row, [operator, column, value]: Filter) => {
  const actual = valueOf(row, column);
  if (operator === "gte") return String(actual) >= String(value);
  if (operator === "ilike") return actual !== null && ilike(String(actual), String(value));
  return actual === value;
};

type Column = { name: string; jsonPath?: string };

/**
 * The names under which the columns of a `select` list stand in the answer (`messages(count)` is `messages`, `alias:column` is
 * `alias`), or null for "all". A row carries an alias under its own name already, only a JSON path (`alias:column->>key`) is read.
 */
function selected(columns: string): Column[] | null {
  // Commas in parentheses belong to the nested selection.
  const parts = columns.split(/,(?![^(]*\))/).map((part) => {
    const name = part.split(/[(:!]/)[0].trim();
    return part.includes("->>") ? { name, jsonPath: part.slice(part.indexOf(":") + 1).trim() } : { name };
  });
  return parts.some(({ name }) => name === "*") ? null : parts.filter(({ name }) => name);
}

function project(row: Row, columns: Column[] | null): Row {
  if (!columns) return row;
  return Object.fromEntries(
    columns.filter(({ name, jsonPath }) => jsonPath || name in row).map(({ name, jsonPath }) => [name, valueOf(row, jsonPath ?? name)])
  );
}

export type Read = {
  table: string;
  columns: string;
  filters: Filter[];
  head: boolean;
  range?: [number, number];
  limit?: number;
};

type Result = { data: Row[] | null; count: number | null; error: { message: string } | null };

export type TablesClientOptions = {
  tables?: Record<string, Row[]>;
  /** Answer per function name of `rpc`. */
  rpc?: Record<string, Row[]>;
  /** Message per table or function name: the query then delivers this error. */
  errors?: Record<string, string>;
};

export function tablesClient({ tables = {}, rpc = {}, errors = {} }: TablesClientOptions = {}) {
  const reads: Read[] = [];
  const rpcCalls: string[] = [];

  function failure(name: string): Result | null {
    return Object.hasOwn(errors, name) ? { data: null, count: null, error: { message: errors[name] } } : null;
  }

  function from(table: string) {
    const read: Read = { table, columns: "", filters: [], head: false };
    reads.push(read);
    const order: { column: string; ascending: boolean }[] = [];
    let counted = false;

    const matching = () => {
      const rows = (tables[table] ?? []).filter((row) => read.filters.every((filter) => matches(row, filter)));
      // The first `order` decides, later ones only on a tie.
      return [...rows].sort((a, b) => {
        for (const { column, ascending } of order) {
          const left = String(a[column]);
          const right = String(b[column]);
          if (left !== right) return left.localeCompare(right) * (ascending ? 1 : -1);
        }
        return 0;
      });
    };
    const run = (): Result => {
      const failed = failure(table);
      if (failed) return failed;
      const all = matching();
      let rows = all;
      if (read.range) rows = rows.slice(read.range[0], read.range[1] + 1);
      if (read.limit !== undefined) rows = rows.slice(0, read.limit);
      const columns = selected(read.columns);
      return {
        data: read.head ? null : rows.map((row) => project(row, columns)),
        count: counted ? all.length : null,
        error: null,
      };
    };

    const chain = {
      select: (columns = "*", options?: { count?: string; head?: boolean }) => {
        read.columns = columns;
        counted = options?.count === "exact";
        read.head = options?.head === true;
        return chain;
      },
      eq: (column: string, value: unknown) => {
        read.filters.push(["eq", column, value]);
        return chain;
      },
      is: (column: string, value: unknown) => {
        read.filters.push(["is", column, value]);
        return chain;
      },
      gte: (column: string, value: unknown) => {
        read.filters.push(["gte", column, value]);
        return chain;
      },
      ilike: (column: string, pattern: string) => {
        read.filters.push(["ilike", column, pattern]);
        return chain;
      },
      order: (column: string, options?: { ascending?: boolean }) => {
        order.push({ column, ascending: options?.ascending ?? true });
        return chain;
      },
      limit: (count: number) => {
        read.limit = count;
        return chain;
      },
      range: (first: number, last: number) => {
        read.range = [first, last];
        return chain;
      },
      maybeSingle: async () => {
        const result = run();
        return { ...result, data: result.data?.[0] ?? null };
      },
      then: <T, E = never>(resolve: (value: Result) => T, reject?: (reason: unknown) => E) =>
        Promise.resolve(run()).then(resolve, reject),
    };
    return chain;
  }

  return {
    reads,
    rpcCalls,
    from,
    rpc: async (name: string): Promise<Result> => {
      rpcCalls.push(name);
      return failure(name) ?? { data: rpc[name] ?? [], count: null, error: null };
    },
  };
}
