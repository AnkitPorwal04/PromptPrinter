// scripts/reconcile-project-files-storage.mjs also loads this file, with Node itself and without a bundler. So it stays without
// imports and without TypeScript that Node can't simply omit (enum, namespace); the script's test loads it as Node does.

/**
 * How many storage paths go into one `storage.remove()` call.
 *
 * Supabase takes the paths as a JSON array in the request body, so one call
 * with thousands of entries is a single very large request — the failure mode
 * is the whole batch erroring out, which for account deletion means every file
 * is left behind rather than some.
 *
 * Deleting a PROJECT never needs this (MAX_FILES_PER_PROJECT caps it at 10),
 * but deleting an ACCOUNT removes every file across every project, and an admin
 * account has no project cap (shared/lib/plans.ts) — so that path has no upper bound at all.
 */
export const STORAGE_REMOVE_BATCH = 100;

export function chunkPaths(paths: string[], size: number = STORAGE_REMOVE_BATCH): string[][] {
  if (size < 1) throw new Error("chunkPaths: size must be >= 1");
  const out: string[][] = [];
  for (let i = 0; i < paths.length; i += size) out.push(paths.slice(i, i + size));
  return out;
}

/**
 * Removes every path, in batches, and carries on if a batch fails.
 *
 * Independent batches on purpose: a leftover object is invisible and harmless (migration 0029), leaving all because one batch
 * failed is not. Returns how many paths stood in failed batches so the caller can report a number instead of guessing.
 */
export async function removeAllPaths(
  remove: (paths: string[]) => Promise<{ error: unknown } | void>,
  paths: string[],
  size: number = STORAGE_REMOVE_BATCH
): Promise<{ removed: number; failed: number }> {
  let removed = 0;
  let failed = 0;
  for (const batch of chunkPaths(paths, size)) {
    try {
      const result = await remove(batch);
      if (result && "error" in result && result.error) failed += batch.length;
      else removed += batch.length;
    } catch {
      failed += batch.length;
    }
  }
  return { removed, failed };
}

/** This many entries one `list()` call fetches. Without a statement Storage delivers 100 and doesn't say whether there are more. */
export const STORAGE_LIST_PAGE = 100;

type ListOptions = { limit: number; offset: number; sortBy: { column: string; order: string } };
type ListPage = PromiseLike<{ data: { name: string; id?: string | null }[] | null; error: unknown }>;

/**
 * All objects of a bucket under `folder`, also in subfolders: `list()` shows one level, an entry without `id` is a folder. So
 * deleting an account also finds objects that no row points at any more.
 *
 * THROWS on a read error instead of delivering half a list.
 */
export async function listObjectPaths(
  list: (prefix: string, options: ListOptions) => ListPage,
  folder: string
): Promise<string[]> {
  const paths: string[] = [];
  const folders = [folder];
  while (folders.length > 0) {
    const prefix = folders.pop()!;
    for (let offset = 0; ; offset += STORAGE_LIST_PAGE) {
      const { data, error } = await list(prefix, {
        limit: STORAGE_LIST_PAGE,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      if (error) throw error;
      const page = data ?? [];
      for (const entry of page) (entry.id ? paths : folders).push(`${prefix}/${entry.name}`);
      if (page.length < STORAGE_LIST_PAGE) break;
    }
  }
  return paths;
}

/** This many rows PostgREST delivers at most per answer (default max-rows). */
export const POSTGREST_PAGE_SIZE = 1000;

type PathPage = PromiseLike<{ data: { storage_path: string }[] | null; error: unknown }>;

/**
 * Reads all `storage_path` values of a query, page by page.
 *
 * PostgREST cuts an answer at 1000 rows without saying so. Whoever collects the paths for cleaning up storage objects and stops
 * after the first page leaves everything behind as orphans in the bucket that no row points at any more (and that belong to nobody
 * after the account is deleted).
 *
 * `page(from, to)` delivers rows `from` to `to` (both included) and should sort by a stable column (`id`), otherwise two pages of
 * the same query aren't guaranteed free of overlap.
 *
 * THROWS on a read error instead of delivering half a list: the caller decides whether to report the error (delete account: yes,
 * but don't abort) or swallow it. With `keepPartialOnError` the paths of the pages that were read come back instead (delete chat or
 * project, `attachment-storage.ts`).
 */
export async function collectStoragePaths(
  page: (from: number, to: number) => PathPage,
  {
    pageSize = POSTGREST_PAGE_SIZE,
    keepPartialOnError = false,
  }: { pageSize?: number; keepPartialOnError?: boolean } = {}
): Promise<string[]> {
  if (pageSize < 1) throw new Error("collectStoragePaths: pageSize must be >= 1");
  const paths: string[] = [];
  try {
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await page(from, from + pageSize - 1);
      if (error) throw error;
      paths.push(...(data ?? []).map((row) => row.storage_path));
      if (!data || data.length < pageSize) break;
    }
  } catch (err) {
    if (!keepPartialOnError) throw err;
  }
  return paths;
}
