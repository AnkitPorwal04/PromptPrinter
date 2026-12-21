import "server-only";

import { Redis } from "@upstash/redis";

/**
 * The shared Upstash clients; they are only built here (tests/guards/upstash-client.test.ts). Both are `null` unless
 * UPSTASH_REDIS_REST_URL and _TOKEN are both set; each caller decides what that means (the limiter refuses in production, the free
 * allowance too, the daily budgets fall back to no ceiling).
 *
 * Read from the environment when the module loads: tests set the environment and reload the module.
 */
const configured = Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);

/** The client for counters, marks and sets. It parses every response that can be read as JSON. */
export const redis = configured ? Redis.fromEnv() : null;

/**
 * For values that are themselves text (file text, server/project-file-cache.ts): without that parsing. Through `redis` a
 * package.json would come back as an object, and a file containing "42" as a number.
 */
export const rawRedis = configured ? Redis.fromEnv({ automaticDeserialization: false }) : null;
