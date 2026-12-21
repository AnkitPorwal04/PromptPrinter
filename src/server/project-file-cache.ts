import "server-only";

import { rawRedis } from "@/server/security/redis-client";

/**
 * Holds a project file's text per `storage_path` for an hour in Upstash. Every turn of a project chat passes all attached
 * files again (`loadProjectFiles` in features/projects/lib/project-context.ts); without a cache that cost a storage fetch per
 * file and turn, although the files do not change during a conversation.
 *
 * Correct without invalidation, because `storage_path` is fixed after upload: project-files.tsx uploads every file under a
 * new path with its own id, and nothing is ever changed in place, only uploaded anew (new path) or deleted (the row
 * disappears). An entry for a deleted file is read by nobody and expires with the TTL below.
 *
 * Only paths in the account's folder (`{ownerId}/…`): a hit would otherwise come without any ownership check, and which path
 * a row names decides who writes it.
 *
 * Without Upstash every call loads directly, as in rate-limit.ts: uncached, but correct.
 */

const CACHE_PREFIX = "promptprinter/project-file";
const TTL_SECONDS = 60 * 60;

export async function getCachedFileContent(
  ownerId: string,
  storagePath: string,
  download: () => Promise<string | null>
): Promise<string | null> {
  if (!storagePath.startsWith(`${ownerId}/`)) return null;
  if (!rawRedis) return download();

  const key = `${CACHE_PREFIX}:${storagePath}`;
  try {
    // Only text is a hit. Anything else from Upstash is reloaded instead of passed on as file text.
    const cached: unknown = await rawRedis.get(key);
    if (typeof cached === "string") return cached;
  } catch {
    // Upstash unreachable: load uncached for this turn.
  }

  const text = await download();
  if (text !== null) {
    try {
      await rawRedis.set(key, text, { ex: TTL_SECONDS });
    } catch {
      // A failed write only means the next turn loads again.
    }
  }
  return text;
}
