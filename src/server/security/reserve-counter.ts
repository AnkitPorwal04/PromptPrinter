import "server-only";

import { redis } from "@/server/security/redis-client";

export type CounterReservation = { allowed: boolean; release: () => Promise<void> };

// `decr` on an expired key created the value -1 without expiry. The script only subtracts what is still there.
const RELEASE_SCRIPT = `if redis.call('EXISTS', KEYS[1]) == 1 then return redis.call('DECR', KEYS[1]) end return 0`;

/**
 * The one rule behind the cost brakes (free allowance, daily budgets): count up atomically, reserve a slot, `release()` gives it
 * back if the call did not happen.
 *
 * Counting and expiry run in one transaction: a key without expiry would stay forever, and an error between two single commands
 * would have used up the slot without anyone returning it. `NX` leaves the first call's expiry alone.
 *
 * `null` without Redis or on a Redis error: callers then run without this limit (fail open); a glitch should not switch the chat
 * off for everyone, and the hourly limit still applies. `onExhausted` runs on every overrun, with the current state.
 */
export async function reserveCounter({
  key,
  limit,
  ttlSeconds,
  onExhausted,
}: {
  key: string;
  limit: number;
  ttlSeconds: number;
  onExhausted?: (count: number) => void;
}): Promise<CounterReservation | null> {
  if (!redis) return null;
  try {
    const [count] = await redis.multi().incr(key).expire(key, ttlSeconds, "NX").exec<[number, 0 | 1]>();
    if (count > limit) onExhausted?.(count);
    return {
      allowed: count <= limit,
      release: async () => {
        try {
          await redis!.eval(RELEASE_SCRIPT, [key], []);
        } catch {
          // Best effort: a missed release holds the slot until expiry, it never grants too much.
        }
      },
    };
  } catch {
    return null;
  }
}
