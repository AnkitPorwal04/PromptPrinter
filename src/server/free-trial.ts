import "server-only";

import { createHash } from "node:crypto";
import { redis } from "@/server/security/redis-client";
import { reserveCounter, type CounterReservation } from "@/server/security/reserve-counter";
import { clientAddressBucket } from "@/server/security/rate-limit";
import { logWarning } from "@/shared/lib/observability";
import { FREE_TRIAL } from "@/shared/lib/plans";

// The free allowance: a Free account without its own key gets FREE_TRIAL.prompts finished prompts over the server key, at
// most FREE_TRIAL.turns turns (follow-up questions do not count as a prompt but as a turn). Accounts can be created without
// mail confirmation at will, so three limits that do not hang on the account sit in front: turns per IP and day, the
// allowance's own daily budget and behind it the general daily budget of the server key (model-call.ts). All in Redis, no migration.
//
// Without Redis there is no free allowance in production (fail closed): the server key's daily budget fails open because it
// is only the backstop; the allowance, however, is a gift, and without a counter it would be unlimited. In development a
// Map in the process counts, so the flow stays testable locally without Upstash.

const ACCOUNT_TTL_SECONDS = 400 * 24 * 60 * 60;
const DAY_TTL_SECONDS = 2 * 24 * 60 * 60;

/** Turns per IP and day: two full allowances, after that another account from the same connection does not help any more. */
export const FREE_TRIAL_TURNS_PER_IP_DAY = 2 * FREE_TRIAL.turns;

/**
 * Turns of the free allowance per UTC day, across all accounts. 200 turns cost about $2.40 a day on glm-4.5-air in the worst
 * case (24k tokens in, 6k out), considerably less on average. Changeable via FREE_TRIAL_DAILY_CALLS.
 */
const DEFAULT_DAILY_CALLS = 200;

function dailyCalls(): number {
  const raw = Number(process.env.FREE_TRIAL_DAILY_CALLS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_DAILY_CALLS;
}

const promptsKey = (userId: string) => `free-trial:prompts:${userId}`;
const turnsKey = (userId: string) => `free-trial:turns:${userId}`;
/** Per connection: IPv4 the address, IPv6 its /64 (clientAddressBucket), otherwise every address of a /64 would count anew. */
const ipKey = (req: Request, day: string) => `free-trial:ip:${clientAddressBucket(req)}:${day}`;
const dayKey = (day: string) => `free-trial:day:${day}`;
const utcDay = () => new Date().toISOString().slice(0, 10);

// ─── Counters: Redis, a Map in development without Redis ───────────────────────

const memory = new Map<string, number>();
const memorySets = new Map<string, Set<string>>();
const memoryAllowed = () => !redis && process.env.NODE_ENV !== "production";

/** Tests only. */
export function __resetFreeTrialMemoryForTests(): void {
  memory.clear();
  memorySets.clear();
}

async function readCount(key: string): Promise<number | null> {
  if (memoryAllowed()) return memory.get(key) ?? 0;
  if (!redis) return null;
  try {
    const raw = Number((await redis.get<number>(key)) ?? 0);
    return Number.isFinite(raw) ? Math.max(0, raw) : null;
  } catch {
    return null;
  }
}

async function reserve(key: string, limit: number, ttlSeconds: number): Promise<CounterReservation | null> {
  if (memoryAllowed()) {
    const count = (memory.get(key) ?? 0) + 1;
    memory.set(key, count);
    return {
      allowed: count <= limit,
      release: async () => {
        memory.set(key, Math.max(0, (memory.get(key) ?? 1) - 1));
      },
    };
  }
  return reserveCounter({ key, limit, ttlSeconds });
}

/** Counts up without a limit and returns the new value; null on a Redis error. */
async function increment(key: string): Promise<number | null> {
  if (memoryAllowed()) {
    const count = (memory.get(key) ?? 0) + 1;
    memory.set(key, count);
    return count;
  }
  if (!redis) return null;
  try {
    const [count] = await redis.multi().incr(key).expire(key, ACCOUNT_TTL_SECONDS, "NX").exec<[number, 0 | 1]>();
    return count;
  } catch {
    return null;
  }
}

// ─── Delivered prompts ──────────────────────────────────────────────────────────
//
// A trial run in the free allowance only applies to a prompt Finn delivered to this account (hash in Redis), otherwise trial
// runs would be raw model calls with arbitrary text. The hash takes the prompt as extractPrompt returns it; filled-in
// placeholders are checked by api/test-run against this version.

const deliveredKey = (userId: string) => `free-trial:delivered:${userId}`;

/** Tests only: records a hash as delivered without using up a turn. */
export function __markDeliveredForTests(userId: string, promptHash: string): void {
  const set = memorySets.get(deliveredKey(userId)) ?? new Set<string>();
  set.add(promptHash);
  memorySets.set(deliveredKey(userId), set);
}

/** Hash of a prompt for the list of delivered prompts and the key "one trial run per prompt". */
export function deliveredPromptHash(prompt: string): string {
  return createHash("sha256").update(prompt.replace(/\r\n/g, "\n").trim()).digest("hex").slice(0, 32);
}

async function rememberDelivered(userId: string, prompt: string): Promise<void> {
  const hash = deliveredPromptHash(prompt);
  if (memoryAllowed()) {
    const set = memorySets.get(deliveredKey(userId)) ?? new Set<string>();
    set.add(hash);
    memorySets.set(deliveredKey(userId), set);
    return;
  }
  if (!redis) return;
  try {
    await redis.multi().sadd(deliveredKey(userId), hash).expire(deliveredKey(userId), ACCOUNT_TTL_SECONDS).exec();
  } catch {
    // Without an entry this prompt gets no free trial run; the prompt itself is delivered.
  }
}

/** null on a Redis error. */
async function wasDelivered(userId: string, promptHash: string): Promise<boolean | null> {
  if (memoryAllowed()) return memorySets.get(deliveredKey(userId))?.has(promptHash) ?? false;
  if (!redis) return null;
  try {
    return (await redis.sismember(deliveredKey(userId), promptHash)) === 1;
  } catch {
    return null;
  }
}

// ─── Lesen ────────────────────────────────────────────────────────────────────

/** How many free prompts the account has left; null if the allowance cannot be counted right now (no Redis). */
export async function freePromptsLeft(userId: string): Promise<number | null> {
  const [prompts, turns] = await Promise.all([readCount(promptsKey(userId)), readCount(turnsKey(userId))]);
  if (prompts === null || turns === null) return null;
  if (turns >= FREE_TRIAL.turns) return 0;
  return Math.max(0, FREE_TRIAL.prompts - prompts);
}

// ─── Reservieren ──────────────────────────────────────────────────────────────

export type FreeTrialSlot = {
  /** Returns turn, IP slot and day slot if the turn cost nothing. */
  release: () => Promise<void>;
  /**
   * The turn delivered a finished prompt: counts it, remembers it for the trial run and returns how many remain. `undefined`
   * if the state cannot be read right now (Redis): the chat then says nothing instead of "0".
   */
  promptDelivered: (prompt: string) => Promise<number | undefined>;
  /** The turn was a follow-up question: how many prompts remain (unchanged, but the turn limit may be reached). */
  promptsLeft: () => Promise<number | undefined>;
};

export type FreeTrialRefusal = "exhausted" | "budget" | "unavailable";

type Step<R extends string> = { key: string; limit: number; ttl: number; refusal: R };

/**
 * Reserves the steps in order. If one fails, all up to then are returned, and the answer is its refusal (without Redis
 * "unavailable"); otherwise the return of all slots.
 */
async function reserveAll<R extends string>(
  steps: Step<R>[]
): Promise<{ release: () => Promise<void> } | R | "unavailable"> {
  const held: CounterReservation[] = [];
  const release = async () => {
    for (const r of held.splice(0)) await r.release();
  };
  for (const step of steps) {
    const r = await reserve(step.key, step.limit, step.ttl);
    if (!r) {
      await release();
      return "unavailable";
    }
    if (!r.allowed) {
      await r.release();
      await release();
      return step.refusal;
    }
    held.push(r);
  }
  return { release };
}

/** Limit per IP and day and the daily budget: apply to everything that runs on the server key in the free allowance. */
function sharedSteps(req: Request): Step<"budget">[] {
  const day = utcDay();
  return [
    { key: ipKey(req, day), limit: FREE_TRIAL_TURNS_PER_IP_DAY, ttl: DAY_TTL_SECONDS, refusal: "budget" },
    { key: dayKey(day), limit: dailyCalls(), ttl: DAY_TTL_SECONDS, refusal: "budget" },
  ];
}

function logBudgetRefusal(refusal: string): void {
  if (refusal === "budget") logWarning("free_trial.refused", { reason: refusal, day: utcDay() });
}

/**
 * Reserves a turn in the free allowance. Order: prompts (read only), the account's turns, the IP's turns, the day's budget.
 * Every refusal returns what was reserved up to then.
 */
export async function reserveFreeTrialTurn(req: Request, userId: string): Promise<FreeTrialSlot | FreeTrialRefusal> {
  const prompts = await readCount(promptsKey(userId));
  if (prompts === null) return "unavailable";
  if (prompts >= FREE_TRIAL.prompts) return "exhausted";

  const held = await reserveAll<FreeTrialRefusal>([
    { key: turnsKey(userId), limit: FREE_TRIAL.turns, ttl: ACCOUNT_TTL_SECONDS, refusal: "exhausted" },
    ...sharedSteps(req),
  ]);
  if (typeof held === "string") {
    logBudgetRefusal(held);
    return held;
  }

  return {
    release: held.release,
    promptsLeft: async () => (await freePromptsLeft(userId)) ?? undefined,
    promptDelivered: async (prompt: string) => {
      // No limit when counting up: the check comes before the turn. If two turns run at the same time, a fourth prompt can get
      // through; the turn limit keeps that small too.
      await rememberDelivered(userId, prompt);
      const used = await increment(promptsKey(userId));
      return used === null ? undefined : Math.max(0, FREE_TRIAL.prompts - used);
    },
  };
}

// ─── Probelauf (api/test-run) ─────────────────────────────────────────────────

const testRunKey = (userId: string, promptHash: string) => `free-trial:test-run:${userId}:${promptHash}`;
const testRunsKey = (userId: string) => `free-trial:test-runs:${userId}`;

/**
 * `used`: this prompt already had its trial run, or the account has as many as free prompts. `notDelivered`: Finn did not
 * deliver this prompt to this account. `accountUsed`: the account has had as many trial runs as free prompts.
 */
export type FreeTrialTestRunRefusal = "used" | "accountUsed" | "notDelivered" | "budget" | "unavailable";

/**
 * A trial run in the free allowance: at most one per prompt (key from the prompt's hash) and at most as many as free
 * prompts. It counts neither as a free prompt nor as a turn, but against the limit per IP and the allowance's daily budget,
 * because it also runs on the server key.
 */
export async function reserveFreeTrialTestRun(
  req: Request,
  userId: string,
  promptHash: string
): Promise<FreeTrialSlot | FreeTrialTestRunRefusal> {
  const delivered = await wasDelivered(userId, promptHash);
  if (delivered === null) return "unavailable";
  if (!delivered) return "notDelivered";
  const held = await reserveAll<FreeTrialTestRunRefusal>([
    { key: testRunKey(userId, promptHash), limit: 1, ttl: ACCOUNT_TTL_SECONDS, refusal: "used" },
    { key: testRunsKey(userId), limit: FREE_TRIAL.prompts, ttl: ACCOUNT_TTL_SECONDS, refusal: "accountUsed" },
    ...sharedSteps(req),
  ]);
  if (typeof held === "string") {
    logBudgetRefusal(held);
    return held;
  }
  const left = async () => (await freePromptsLeft(userId)) ?? undefined;
  return { release: held.release, promptsLeft: left, promptDelivered: left };
}
