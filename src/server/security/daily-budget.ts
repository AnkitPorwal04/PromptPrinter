import "server-only";

import { logWarning } from "@/shared/lib/observability";
import { redis } from "@/server/security/redis-client";
import { reserveCounter, type CounterReservation } from "@/server/security/reserve-counter";

// The server's daily budgets (server key and fallback provider). rate-limit.ts passes the three functions on, so callers import
// from there.

const TWO_DAYS_SECONDS = 2 * 24 * 60 * 60;

/** The UTC day as YYYY-MM-DD, the day part of both keys. */
function utcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

// ─── Global daily budget for the server's own provider key ──────────────────

/**
 * Default ceiling on calls per UTC day that run on the SERVER's provider key.
 *
 * Roughly $0.012 per call at the observed worst case (24k input + 6144 output tokens on glm-4.5-air), so 1000 bounds a bad day at
 * about $12 rather than at "whatever the internet felt like".
 *
 * Who can spend this budget (shared/lib/plans.ts): turns in the free allowance, which already pass their own smaller daily budget
 * first (server/free-trial.ts), and admins. An account with its own key never calls it; BYOK runs on its own account. The limit
 * therefore sits far above the free allowance's daily budget: it is never meant to be the everyday brake, only the one for a leak.
 *
 * Override with LLM_DAILY_CALL_BUDGET once real traffic says otherwise: that is a business decision, not a code change.
 */
const DEFAULT_DAILY_SERVER_KEY_CALLS = 1000;

function dailyServerKeyBudget(): number {
  const raw = Number(process.env.LLM_DAILY_CALL_BUDGET);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_DAILY_SERVER_KEY_CALLS;
}

/**
 * Today's server-key call count and its ceiling, without consuming a slot.
 * Feeds the admin ops view — the counter is the one number
 * that would have made the anonymous-chat hole visible while it was open, so
 * it needs to be readable somewhere other than a log line.
 */
export async function readDailyServerKeyUsage(): Promise<{
  used: number;
  budget: number;
} | null> {
  const budget = dailyServerKeyBudget();
  if (!redis) return null;
  try {
    const day = utcDay();
    const used = await redis.get<number>(`llm-daily-calls:${day}`);
    return { used: Number(used ?? 0), budget };
  } catch {
    return null;
  }
}

// The day of the last warning, not a boolean: a long-lived container should report every exhausted day.
let budgetWarnedOn: string | null = null;

/**
 * The circuit breaker behind QA finding S-1's per-route fixes: a global ceiling
 * on how much the server's own key can be spent in one day, regardless of who
 * is calling or through which route.
 *
 * The free-trial limits and the hourly limit both assume the attacker is a user.
 * This one does not — it is the backstop for the *next* leak, the one nobody
 * has found yet, and it is the only control that would have bounded the damage
 * of the anonymous-chat hole while it was open.
 *
 * Deliberately NOT exempt for admins: this is a spend ceiling on one shared
 * resource (the operator's own provider account), not a fairness quota, so
 * "who is asking" is the wrong axis. BYOK calls never reach here at all — they
 * run on the user's own key and cost the operator nothing, which is also what
 * makes tripping this survivable: a BYOK user keeps working.
 *
 * Fails OPEN when Redis is unavailable: a hiccup must not take chat down for
 * everyone, and the hourly limit still applies. The free trial itself fails
 * closed without Redis (server/free-trial.ts), so this only stays open for
 * admins and the next unknown leak.
 */
export async function reserveServerKeyCall(): Promise<CounterReservation | null> {
  const day = utcDay();
  const budget = dailyServerKeyBudget();
  return reserveCounter({
    key: `llm-daily-calls:${day}`,
    limit: budget,
    ttlSeconds: TWO_DAYS_SECONDS,
    onExhausted: (used) => {
      if (budgetWarnedOn === day) return;
      budgetWarnedOn = day;
      logWarning("spend_guard.budget_exhausted", {
        day,
        used,
        budget,
        note: "Server-Key gesperrt, BYOK laeuft weiter. LLM_DAILY_CALL_BUDGET pruefen.",
      });
    },
  });
}

/**
 * Own daily budget for turns that run on Gemini because Z.ai is down (llm-failover.ts).
 *
 * A separate number because Gemini costs clearly more per turn than glm-4.5-air (roughly eight times: $1.50/$9.00 against
 * $0.20/$1.10 per million tokens). If an outage pushed the whole 1000 turns of the normal budget onto Gemini, the bill would be
 * about eight times as high. With 200 turns (about $4.50 in the observed case of 6k in, 1.5k out) the outage stays a bounded
 * expense, and the turn also keeps counting against the normal budget (it already reserved its slot there).
 *
 * Once used up, no turn runs on Gemini any more and the user gets the honest error message of the outage: that is the intended
 * ceiling, not a bug. Adjustable through LLM_FAILOVER_DAILY_CALLS.
 */
const DEFAULT_DAILY_FAILOVER_CALLS = 200;

function dailyFailoverBudget(): number {
  const raw = Number(process.env.LLM_FAILOVER_DAILY_CALLS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_DAILY_FAILOVER_CALLS;
}

let failoverBudgetWarnedOn: string | null = null;

/**
 * Reserves a failover turn for today (UTC). Same shape as reserveServerKeyCall: `null` without Redis or on a Redis error (then
 * no ceiling applies; a turn on the fallback provider beats none), and `release()` gives the slot back if Gemini fails too.
 */
export async function reserveFailoverCall(): Promise<CounterReservation | null> {
  const day = utcDay();
  const budget = dailyFailoverBudget();
  return reserveCounter({
    key: `llm-failover-calls:${day}`,
    limit: budget,
    ttlSeconds: TWO_DAYS_SECONDS,
    onExhausted: (used) => {
      if (failoverBudgetWarnedOn === day) return;
      failoverBudgetWarnedOn = day;
      logWarning("spend_guard.failover_budget_exhausted", {
        day,
        used,
        budget,
        note: "Ausweich-Anbieter gesperrt, solange Z.ai ausfaellt antworten Zuege mit einem Fehler. LLM_FAILOVER_DAILY_CALLS pruefen.",
      });
    },
  });
}
