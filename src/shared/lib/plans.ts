/**
 * There is one plan: Free. PromptPrinter is free and open source, nothing is paid.
 *
 * The column `profiles.plan` stays in the database, the code no longer reads its value: even an old row with `'pro'` is a free
 * account (toPlanKey). `plan` still stands in answers like `api/cli/me` and in the chat's rejections, so their shape stays the same
 * for the terminal app.
 */
export type PlanKey = "free";

export type PlanLimits = { projects: number; chatMessages: number };

/**
 * What an account may do.
 *
 * `chatMessages` is the access to the server key: 0 means the account chats with its own key (BYOK) or in the free allowance
 * (FREE_TRIAL, server/free-trial.ts), `Infinity` (admins only, effectiveLimits) means without limit. There is no monthly quota in
 * between. An own key always lifts the chat limit, the project limit stays.
 *
 * Saving prompts doesn't count: it calls no model. ACCOUNT_CEILINGS below is a technical ceiling, not a limit of the plan.
 *
 * `free.projects` also stands in the database trigger enforce_project_cap, because the route is not the only way to write
 * (tests/guards/account-ceilings.test.ts keeps both equal).
 */
export const PLAN_LIMITS: Record<PlanKey, PlanLimits> = {
  free: { projects: 3, chatMessages: 0 },
};

/**
 * The free allowance of an account without its own key: this many finished prompts over the server key, and at most this many turns
 * (a follow-up question is a turn, but not a prompt). It applies once per account, not per month. Enforced in server/free-trial.ts,
 * with a limit per IP and its own daily budget, because accounts arise without mail confirmation.
 */
export const FREE_TRIAL = { prompts: 3, turns: 10 } as const;

const MIB = 1024 * 1024;

/**
 * Ceilings per account, also for admins. They protect the shared database and storage from a single account, normal use never
 * reaches them. They are enforced in the database (migration `*_account_ceilings.sql`, for the versions
 * `*_saved_prompt_versions.sql`), the numbers here are their mirror for tests and docs. Calculation and behaviour at the limit:
 * docs/SETUP.md, "Limits per account".
 */
export const ACCOUNT_CEILINGS = {
  conversations: { rows: 10_000 },
  messages: { rows: 50_000, bytes: 50 * MIB },
  savedPrompts: { rows: 5_000, bytes: 20 * MIB },
  savedPromptVersions: { rows: 20_000, bytes: 40 * MIB },
  projectFiles: { rows: 500 },
  projectFileStorage: { objects: 500, bytes: 100 * MIB },
} as const;

/**
 * Admin is a role (`profiles.is_admin`), not a plan: an admin account has no project limit and the server key without limit (hourly
 * limit and daily budget still apply, server/model-call.ts). Every place that asks "is this account exempt" asks here.
 */
export function effectiveLimits(plan: PlanKey, isAdmin: boolean): PlanLimits {
  return isAdmin ? { projects: Infinity, chatMessages: Infinity } : PLAN_LIMITS[plan];
}

/** Every stored value of `profiles.plan` is Free, also an old `'pro'`. */
export function toPlanKey(_raw: string | null | undefined): PlanKey {
  return "free";
}

/** The two columns of `profiles` from which plan and limits follow. */
export type PlanProfile = { plan?: string | null; is_admin?: boolean | null } | null | undefined;

export type ResolvedPlan = { plan: PlanKey; isAdmin: boolean; limits: PlanLimits };

/**
 * From a row of `profiles` come plan, admin status and the effective limits. A missing row is an account without admin rights.
 * Every place that answers "what may this account do" (chat, projects, memory, pages) calls this instead of rebuilding the
 * consequence (#141).
 */
export function resolvePlan(profile: PlanProfile): ResolvedPlan {
  const plan = toPlanKey(profile?.plan);
  const isAdmin = profile?.is_admin ?? false;
  return { plan, isAdmin, limits: effectiveLimits(plan, isAdmin) };
}

/**
 * Can this account chat only with its own key, and does it have none?
 *
 * Exactly the state in which /api/chat rejects after the free allowance with `kind: "byokRequired"`. The chat pages ask this when
 * rendering, so the hint already stands in the empty chat and not only as an error after sending.
 */
export function requiresOwnKey(plan: PlanKey, isAdmin: boolean, hasOwnKey: boolean): boolean {
  if (hasOwnKey) return false;
  return effectiveLimits(plan, isAdmin).chatMessages <= 0;
}
