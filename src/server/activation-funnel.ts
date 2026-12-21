import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/shared/supabase/database.types";

// Activation by sign-up week (#128): of how many new accounts how many stored a key, got an answer from Finn and saved a
// prompt. Only counters over data the service stores anyway; none of it leaves the server and no content is read. Meant for
// `is_admin` only (the "Operations" section of /usage); the module queries across all accounts with the service-role client.
//
// One query per account and signal instead of a SQL function: migrations on production need Kasum's yes, and the analysis
// should work immediately. At this product's size that is a few dozen small queries, and the cap `FUNNEL_MAX_ACCOUNTS`
// keeps them in bounds. Whoever has far more accounts replaces `loadActivationFunnel` with an aggregate function in the database.

/** How many weeks (including the current one) the view shows. */
export const FUNNEL_WEEKS = 8;

/** Cap on the accounts one call checks; more counts as truncated. */
export const FUNNEL_MAX_ACCOUNTS = 300;

/** How many accounts are checked at once. */
const PROBE_CONCURRENCY = 25;

export type FunnelWeek = {
  /** Monday 00:00 UTC of the sign-up week, `YYYY-MM-DD`. */
  weekStart: string;
  signups: number;
  withKey: number;
  withAnswer: number;
  withSavedPrompt: number;
};

export type ActivationFunnel = {
  /** Oldest week first, current last; weeks without sign-ups are included with zeros. */
  weeks: FunnelWeek[];
  /** There were more accounts than `FUNNEL_MAX_ACCOUNTS`; the oldest are missing. */
  truncated: boolean;
  /** The cap, for the hint on `truncated`. */
  accountLimit: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Monday 00:00 UTC of the week `date` falls in. */
export function weekStartUtc(date: Date): Date {
  const day = (date.getUTCDay() + 6) % 7; // Montag = 0
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - day));
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Start of the oldest week shown. */
export function funnelSince(now: Date, weeks: number = FUNNEL_WEEKS): Date {
  return new Date(weekStartUtc(now).getTime() - (weeks - 1) * 7 * DAY_MS);
}

export type FunnelAccount = { id: string; created_at: string };
export type FunnelSignals = {
  withKey: ReadonlySet<string>;
  withAnswer: ReadonlySet<string>;
  withSavedPrompt: ReadonlySet<string>;
};

/** Distributes accounts and their signals over weeks. Pure, no database. */
export function buildFunnelWeeks(
  accounts: readonly FunnelAccount[],
  signals: FunnelSignals,
  now: Date,
  weeks: number = FUNNEL_WEEKS
): FunnelWeek[] {
  const first = funnelSince(now, weeks).getTime();
  const rows: FunnelWeek[] = Array.from({ length: weeks }, (_, i) => ({
    weekStart: isoDay(new Date(first + i * 7 * DAY_MS)),
    signups: 0,
    withKey: 0,
    withAnswer: 0,
    withSavedPrompt: 0,
  }));

  for (const account of accounts) {
    const created = new Date(account.created_at).getTime();
    if (Number.isNaN(created) || created < first) continue;
    const index = Math.floor((weekStartUtc(new Date(created)).getTime() - first) / (7 * DAY_MS));
    const row = rows[index];
    if (!row) continue; // newer than the current week: clock skew, do not count
    row.signups += 1;
    if (signals.withKey.has(account.id)) row.withKey += 1;
    if (signals.withAnswer.has(account.id)) row.withAnswer += 1;
    if (signals.withSavedPrompt.has(account.id)) row.withSavedPrompt += 1;
  }
  return rows;
}

type Admin = Pick<SupabaseClient<Database>, "from">;

/** Which of the accounts have at least one row in `table` (one `limit(1)` query per account). */
async function accountsWithRows(
  admin: Admin,
  table: keyof Database["public"]["Tables"],
  ids: readonly string[],
  extra?: { column: string; value: string }
): Promise<Set<string>> {
  const found = new Set<string>();
  // Table and extra column are data here; the type checker cannot resolve a query over a union of tables.
  const untyped = admin as unknown as Pick<SupabaseClient, "from">;
  for (let i = 0; i < ids.length; i += PROBE_CONCURRENCY) {
    const batch = ids.slice(i, i + PROBE_CONCURRENCY);
    await Promise.all(
      batch.map(async (id) => {
        let query = untyped.from(table).select("user_id").eq("user_id", id);
        if (extra) query = query.eq(extra.column, extra.value);
        const { data: hit } = await query.limit(1);
        if (hit && hit.length > 0) found.add(id);
      })
    );
  }
  return found;
}

/**
 * Activation of the accounts of the last `FUNNEL_WEEKS` weeks.
 *
 * "With key" means: a key is stored today (whoever removes it drops out). "With answer" and "with saved prompt" count what
 * is still stored: whoever deleted the chat or the prompt drops out too. The numbers are a lower bound, not a log.
 */
export async function loadActivationFunnel(
  admin: Admin,
  now: Date = new Date()
): Promise<ActivationFunnel> {
  const { data: recentProfiles } = await admin
    .from("profiles")
    .select("id, created_at")
    .gte("created_at", funnelSince(now).toISOString())
    .order("created_at", { ascending: false })
    .limit(FUNNEL_MAX_ACCOUNTS + 1);

  const rows: FunnelAccount[] = recentProfiles ?? [];
  const truncated = rows.length > FUNNEL_MAX_ACCOUNTS;
  const accounts = rows.slice(0, FUNNEL_MAX_ACCOUNTS);
  const ids = accounts.map((a) => a.id);

  const [withKey, withAnswer, withSavedPrompt] = await Promise.all([
    accountsWithRows(admin, "user_api_keys", ids),
    // One row per turn: `role = assistant` is the answer, not the question.
    accountsWithRows(admin, "messages", ids, { column: "role", value: "assistant" }),
    accountsWithRows(admin, "saved_prompts", ids),
  ]);

  return {
    weeks: buildFunnelWeeks(accounts, { withKey, withAnswer, withSavedPrompt }, now),
    truncated,
    accountLimit: FUNNEL_MAX_ACCOUNTS,
  };
}
