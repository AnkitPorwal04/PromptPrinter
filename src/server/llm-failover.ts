import "server-only";

import type { Redis } from "@upstash/redis";
import { attemptsOf, transientReason } from "@/server/llm-retry";
import { reserveFailoverCall } from "@/server/security/rate-limit";
import { redis } from "@/server/security/redis-client";
import { logEvent, logWarning } from "@/shared/lib/observability";

// Switching to Gemini when Z.ai fails.
//
// ─── Why it is needed ──────────────────────────────────────────────────────
// llm-retry.ts absorbs short blips: three attempts in about two seconds. If Z.ai is down for longer, the chat is dead for
// every user without an own key, and nothing switches. llmConfig() only picks Gemini when ZAI_API_KEY is MISSING: a
// selection at startup, no switching on an outage. The privacy policy nonetheless names Gemini as a "fallback provider if
// Z.ai is unavailable", which was not true until this.
//
// ─── When it switches ──────────────────────────────────────────────────────
// Only when all of this holds:
//   1. The server key is in play. Whoever brings their own key (BYOK) never lands on the operator's account: different
//      costs, different data.
//   2. Both server keys are set (failoverEnabled).
//   3. The attempts against Z.ai are exhausted (llm-retry.ts) AND the error is an OUTAGE: network drop, 408/425/429 without
//      a credit text, 5xx, or no first chunk of text within the time limit (llm.ts).
//   4. For a stream, NO chunk of text has reached the user yet, otherwise the answer would start over and what was read
//      would double.
//   5. The failover daily budget is not used up (rate-limit.ts).
//
// ─── When NOT ──────────────────────────────────────────────────────────────
// 400/401/403/404/422 (wrong key or wrong request; Gemini would have the same problem or hide a broken configuration), a
// 429 with used-up credit (someone should SEE that, not silently redirect to a more expensive bill), an empty answer (a
// model issue, not an outage), and every abort by the user.
//
// ─── Circuit breaker ───────────────────────────────────────────────────────
// Without it every turn during an outage would first run three times against the dead provider before reaching Gemini. The
// breaker remembers the outage for ALL instances (Redis):
//   - 3 failed turns in a row within 2 minutes open it.
//   - While open, turns go straight to Gemini for 60 seconds.
//   - Then "probation" (5 minutes): one turn tries Z.ai again. If it works, the breaker is closed. If it fails, it is open
//     again at once, without needing three turns again.
// Without Redis (locally) the same flow applies per process. If Redis fails, the breaker counts as closed: Z.ai is asked
// first as usual.
//
// ─── Cost ──────────────────────────────────────────────────────────────────
// A turn still counts once against the free allowance and the normal daily budget (the reservation is in the route, before
// the call). In addition, a failover turn takes a slot in its own budget, because Gemini costs about eight times as much per
// turn. If Gemini fails too, the slot is returned.

export type ServerProvider = "zai" | "gemini";

/** Both server keys present: only then is there anything to switch to. */
export function failoverEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.ZAI_API_KEY?.trim()) && Boolean(env.GEMINI_API_KEY?.trim());
}

/**
 * Is this an OUTAGE of the provider, and if so why (for the log)?
 *
 * Deliberately narrower than "any error": see "When NOT" above. Builds on transientReason() (408/425/429 without a credit
 * text, 5xx, network drop) and adds the time limit, which llm-retry.ts never retries but for which ANOTHER provider is
 * exactly the right answer.
 */
export function outageReason(err: unknown): string | null {
  if (!err) return null;
  // The user aborted: no outage.
  if (err instanceof DOMException && err.name === "AbortError") return null;
  if (err instanceof Error && (err.name === "AbortError" || err.name === "LlmEmptyReplyError")) {
    return null;
  }
  if (err instanceof DOMException && err.name === "TimeoutError") return "timeout";
  return transientReason(err);
}

// ─── Der Leistungsschalter ─────────────────────────────────────────────────

/** What the breaker needs: keys with an expiry, nothing more. */
export type BreakerStore = {
  exists(keys: string[]): Promise<boolean[]>;
  set(key: string, ttlSeconds: number): Promise<void>;
  /** Counts up; the expiry applies from the first time. */
  incr(key: string, ttlSeconds: number): Promise<number>;
  del(keys: string[]): Promise<void>;
};

export const BREAKER_CONFIG = {
  /** Failed turns in a row that open the breaker. */
  failuresToOpen: 3,
  /** They must lie within this window. */
  failureWindowSeconds: 120,
  /** For this long turns go straight to Gemini. */
  openSeconds: 60,
  /** After that, for this long a single failure counts as an immediate reopen. */
  probationSeconds: 300,
} as const;

const KEY_OPEN = "llm-breaker:zai:open";
const KEY_PROBATION = "llm-breaker:zai:probation";
const KEY_FAILS = "llm-breaker:zai:fails";

export type Breaker = {
  /** Where the next turn goes, and whether it is a probe after a pause. */
  pick(): Promise<{ provider: ServerProvider; probe: boolean }>;
  /** A turn failed because of a Z.ai outage. */
  recordFailure(): Promise<void>;
  /** A turn against Z.ai went through. Only a probe changes anything. */
  recordSuccess(probe: boolean): Promise<void>;
};

export function createBreaker(store: BreakerStore): Breaker {
  const { failuresToOpen, failureWindowSeconds, openSeconds, probationSeconds } = BREAKER_CONFIG;

  async function open(reason: string, failures?: number) {
    await store.set(KEY_OPEN, openSeconds);
    await store.set(KEY_PROBATION, probationSeconds);
    await store.del([KEY_FAILS]);
    logWarning("llm.breaker_open", { provider: "zai", reason, failures, openSeconds });
  }

  return {
    async pick() {
      try {
        const [isOpen, onProbation] = await store.exists([KEY_OPEN, KEY_PROBATION]);
        if (isOpen) return { provider: "gemini", probe: false };
        return { provider: "zai", probe: onProbation };
      } catch {
        // Redis gone: ask Z.ai first as usual, never fail because of the breaker.
        return { provider: "zai", probe: false };
      }
    },

    async recordFailure() {
      try {
        const [, onProbation] = await store.exists([KEY_OPEN, KEY_PROBATION]);
        if (onProbation) {
          await open("probe_failed");
          return;
        }
        const failures = await store.incr(KEY_FAILS, failureWindowSeconds);
        if (failures >= failuresToOpen) await open("threshold", failures);
      } catch {
        // Best effort: a lost counter only means it takes one turn longer.
      }
    },

    async recordSuccess(probe: boolean) {
      if (!probe) return;
      try {
        await store.del([KEY_PROBATION, KEY_FAILS]);
        logEvent("llm.breaker_closed", { provider: "zai" });
      } catch {
        // The probation expires by itself.
      }
    },
  };
}

/** Per process, for local use without Redis and for tests. `now` is replaceable. */
export function createMemoryStore(now: () => number = Date.now): BreakerStore {
  const entries = new Map<string, { value: number; expiresAt: number }>();

  function live(key: string) {
    const entry = entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= now()) {
      entries.delete(key);
      return undefined;
    }
    return entry;
  }

  return {
    async exists(keys) {
      return keys.map((key) => live(key) !== undefined);
    },
    async set(key, ttlSeconds) {
      entries.set(key, { value: 1, expiresAt: now() + ttlSeconds * 1000 });
    },
    async incr(key, ttlSeconds) {
      const entry = live(key);
      if (entry) {
        entry.value += 1;
        return entry.value;
      }
      entries.set(key, { value: 1, expiresAt: now() + ttlSeconds * 1000 });
      return 1;
    },
    async del(keys) {
      for (const key of keys) entries.delete(key);
    },
  };
}

function createRedisStore(client: Redis): BreakerStore {
  return {
    async exists(keys) {
      const values = await client.mget<(string | number | null)[]>(...keys);
      return values.map((value) => value !== null && value !== undefined);
    },
    async set(key, ttlSeconds) {
      await client.set(key, "1", { ex: ttlSeconds });
    },
    // A transaction like in server/security/reserve-counter.ts: a counter without expiry would collect outages over weeks and
    // then open the breaker although there are not three in the window. `NX` lets the window run from the first outage and
    // gives a counter without expiry one on the next.
    async incr(key, ttlSeconds) {
      const [count] = await client.multi().incr(key).expire(key, ttlSeconds, "NX").exec<[number, 0 | 1]>();
      return count;
    },
    async del(keys) {
      await client.del(...keys);
    },
  };
}

let sharedBreaker: Breaker | undefined;

/** Tests only: forgets this process's breaker so no test inherits the previous one's state. */
export function __resetServerBreakerForTests(): void {
  sharedBreaker = undefined;
}

/** This process's breaker: Redis if configured, otherwise memory. */
export function serverBreaker(): Breaker {
  sharedBreaker ??= createBreaker(redis ? createRedisStore(redis) : createMemoryStore());
  return sharedBreaker;
}

// ─── Der Ablauf ────────────────────────────────────────────────────────────

export type FailoverOptions = {
  signal?: AbortSignal;
  /** Called before a provider is asked, so the route knows the real one. */
  onProvider?: (provider: ServerProvider) => void;
  /** Tests only. */
  breaker?: Breaker;
};

type Slot = { release: () => Promise<void> };
const NO_SLOT: Slot = { release: async () => {} };

/** May we switch after this error? Returns the claimed slot in the failover budget, or null if the error should stand. */
async function claimFailover(err: unknown, opts: FailoverOptions, breaker: Breaker): Promise<Slot | null> {
  const reason = outageReason(err);
  if (!reason) return null;
  if (opts.signal?.aborted) return null;

  await breaker.recordFailure();

  const slot = await reserveFailoverCall();
  if (slot && !slot.allowed) {
    // rate-limit.ts has already written the warning.
    await slot.release();
    return null;
  }

  logWarning("llm.failover", {
    from: "zai",
    to: "gemini",
    reason,
    attempts: attemptsOf(err),
  });
  return slot ?? NO_SLOT;
}

/** If the breaker is open, the turn goes straight to Gemini as long as the budget allows. */
async function claimDirectGemini(): Promise<Slot | null> {
  const slot = await reserveFailoverCall();
  if (slot && !slot.allowed) {
    await slot.release();
    return null;
  }
  return slot ?? NO_SLOT;
}

/** A stream with a fallback provider. `run(provider)` starts the stream against the named provider (with its retries, see llm.ts). */
export async function* streamWithFailover(
  run: (provider: ServerProvider) => AsyncGenerator<string>,
  opts: FailoverOptions = {}
): AsyncGenerator<string> {
  const breaker = opts.breaker ?? serverBreaker();
  const pick = await breaker.pick();

  if (pick.provider === "gemini") {
    const slot = await claimDirectGemini();
    if (slot) {
      opts.onProvider?.("gemini");
      try {
        yield* run("gemini");
        return;
      } catch (err) {
        await slot.release();
        throw err;
      }
    }
    // Budget used up: better to ask Z.ai after all than deliver nothing.
  }

  opts.onProvider?.("zai");
  let delivered = false;
  try {
    for await (const chunk of run("zai")) {
      delivered = true;
      yield chunk;
    }
  } catch (err) {
    if (delivered) throw err;
    const slot = await claimFailover(err, opts, breaker);
    if (!slot) throw err;

    opts.onProvider?.("gemini");
    try {
      yield* run("gemini");
    } catch (second) {
      await slot.release();
      throw second;
    }
    return;
  }
  await breaker.recordSuccess(pick.probe);
}

/** The same for a call that returns a finished answer (project analysis). */
export async function callWithFailover<T>(
  run: (provider: ServerProvider) => Promise<T>,
  opts: FailoverOptions = {}
): Promise<T> {
  const breaker = opts.breaker ?? serverBreaker();
  const pick = await breaker.pick();

  if (pick.provider === "gemini") {
    const slot = await claimDirectGemini();
    if (slot) {
      opts.onProvider?.("gemini");
      try {
        return await run("gemini");
      } catch (err) {
        await slot.release();
        throw err;
      }
    }
  }

  opts.onProvider?.("zai");
  try {
    const result = await run("zai");
    await breaker.recordSuccess(pick.probe);
    return result;
  } catch (err) {
    const slot = await claimFailover(err, opts, breaker);
    if (!slot) throw err;

    opts.onProvider?.("gemini");
    try {
      return await run("gemini");
    } catch (second) {
      await slot.release();
      throw second;
    }
  }
}
