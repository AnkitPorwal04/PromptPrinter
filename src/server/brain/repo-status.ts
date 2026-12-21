import "server-only";

import { fetchRepoHeadSha, GIT_SHA, parseGithubRepoUrl } from "@/server/brain/github";
import { redis } from "@/server/security/redis-client";

// Has the analysed GitHub repo changed since the analysis? (#244)
//
// A single request to api.github.com (the default branch's tree), compared with the SHA the analysis stored in
// project_brains.repo_ref. Any uncertainty means `null`, never "stale": no hint is better than a wrong one (repo deleted or
// private, limit reached, GitHub unreachable, old entry without SHA).
//
// The Redis cache holds the SHA briefly so a reload or several projects with the same repo do not ask every time. A failure
// is remembered even more briefly, so an exhausted quota is not hit afresh by every call. Without Redis it asks every time.

const CACHE_PREFIX = "promptprinter/brain-head";
const HEAD_TTL_SECONDS = 300;
const FAILURE_TTL_SECONDS = 60;
const FAILURE_MARK = "!";

export async function isRepoStale(
  repoUrl: string | null,
  storedRef: string | null,
  signal?: AbortSignal
): Promise<boolean | null> {
  if (!repoUrl || !storedRef || !GIT_SHA.test(storedRef)) return null;
  const ref = parseGithubRepoUrl(repoUrl);
  if (!ref) return null;

  const key = `${CACHE_PREFIX}:${ref.owner.toLowerCase()}/${ref.repo.toLowerCase()}`;
  let head: string | null = null;
  try {
    const cached = redis ? await redis.get<string>(key) : null;
    if (cached === FAILURE_MARK) return null;
    if (typeof cached === "string" && GIT_SHA.test(cached)) head = cached;
  } catch {
    // Redis unreachable: carry on without the cache.
  }

  if (head === null) {
    try {
      head = await fetchRepoHeadSha(ref, signal);
    } catch {
      // A browser abort is no error at GitHub: it must not block the check for everyone.
      if (signal?.aborted) return null;
      await remember(key, FAILURE_MARK, FAILURE_TTL_SECONDS);
      return null;
    }
    await remember(key, head, HEAD_TTL_SECONDS);
  }
  return head !== storedRef;
}

/**
 * After an analysis: the SHA it read is the repo's state. Otherwise the cache would hold the older SHA for up to
 * HEAD_TTL_SECONDS, and right after "Analyse again" it would say "stale".
 */
export async function rememberRepoHead(repoUrl: string | null, sha: string | null): Promise<void> {
  if (!repoUrl || !sha || !GIT_SHA.test(sha)) return;
  const ref = parseGithubRepoUrl(repoUrl);
  if (!ref) return;
  await remember(`${CACHE_PREFIX}:${ref.owner.toLowerCase()}/${ref.repo.toLowerCase()}`, sha, HEAD_TTL_SECONDS);
}

async function remember(key: string, value: string, ttlSeconds: number): Promise<void> {
  if (!redis) return;
  try {
    await redis.set(key, value, { ex: ttlSeconds });
  } catch {
    // Best effort: the next check simply asks once more.
  }
}
