import "server-only";

import { redis } from "@/server/security/redis-client";
import { createAdminClient } from "@/server/supabase/admin";
import { captureError } from "@/shared/lib/observability";

// The deep check of /api/health: does the server reach the database and Redis. Without a Redis client (single instance)
// only the database counts; whether Upstash may be missing is decided by the route from the configuration.

const TIMEOUT_MS = 2000;

// /api/health is reachable without login. The result therefore holds per instance for this long, and whoever calls the
// address in a loop creates no load on database and Redis.
const REUSE_MS = 10_000;

let last: { startedAt: number; reachable: Promise<boolean> } | null = null;

export function dependenciesReachable(): Promise<boolean> {
  if (!last || Date.now() - last.startedAt >= REUSE_MS) {
    last = { startedAt: Date.now(), reachable: probeAll() };
  }
  return last.reachable;
}

async function probeAll(): Promise<boolean> {
  const results = await Promise.all([
    answers("database", queryDatabase),
    redis ? answers("redis", () => redis!.ping()) : true,
  ]);
  return results.every(Boolean);
}

async function queryDatabase(signal: AbortSignal): Promise<void> {
  const { error } = await createAdminClient().from("profiles").select("id").limit(1).abortSignal(signal);
  if (error) throw error;
}

/** True if the service answers within the deadline. Which one failed and why is only in the log. */
async function answers(dependency: "database" | "redis", ping: (signal: AbortSignal) => Promise<unknown>): Promise<boolean> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("health probe timed out"));
    }, TIMEOUT_MS);
  });
  try {
    await Promise.race([ping(controller.signal), deadline]);
    return true;
  } catch (error) {
    captureError("health.dependency_unreachable", error, { dependency });
    return false;
  } finally {
    clearTimeout(timer);
  }
}
