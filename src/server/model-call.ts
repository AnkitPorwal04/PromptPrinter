import "server-only";

import { reserveServerKeyCall } from "@/server/security/rate-limit";
import type { rateLimit } from "@/server/security/rate-limit";
import type { createClient } from "@/server/supabase/server";
import { llmConfig, selfHostedEndpointActive } from "@/server/llm";
import { getUserOverride } from "@/server/byok";
import { hasZaiConsent } from "@/server/consent";
import { freePromptsLeft, reserveFreeTrialTestRun, reserveFreeTrialTurn, type FreeTrialSlot } from "@/server/free-trial";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { DatabaseReadError, orThrow } from "@/server/supabase/query";
import { captureError } from "@/shared/lib/observability";
import { resolvePlan } from "@/shared/lib/plans";
import type { Messages } from "@/shared/i18n/messages/de";

// The chain before a model call an account triggers: own key, access to the server key (free allowance or admin), consent,
// hourly limit, the server key's daily budget, configuration. It is the project's cost brake, which is why it lives only
// here: /api/chat (chat/allowance.ts), the trial run (api/test-run) and the memory analysis (api/projects/[id]/brain) call
// the same function and differ only in the options. A further consent or protection thus applies to all three.
//
// Who may use the server key (shared/lib/plans.ts): an account without an own key only in the free allowance
// (server/free-trial.ts), and only a caller that passes `freeTrial` offers that; an admin without a limit. There is no
// monthly quota, so no counter per account and month either. In single-instance operation neither applies
// (server/self-hosted.ts).
//
// The order is a contract, and EVERY exit returns what was reserved up to then (releaseReservations): read plan and key,
// access to the server key with consent (the free allowance then reserves its slot), hourly limit, daily budget (last check
// before the model), configuration. Before the first reservation a refusal costs nothing. route.exits.test.ts pins it down for the chat.

type SupabaseClient = NonNullable<Awaited<ReturnType<typeof createClient>>>;

export type ModelCallAllowance = {
  /** The user's own key (BYOK), or null: then the turn runs on the server key. */
  override: Exclude<Awaited<ReturnType<typeof getUserOverride>>, "unreadable">;
  plan: ReturnType<typeof resolvePlan>["plan"];
  isAdmin: boolean;
  /** The turn runs in the free allowance (server/free-trial.ts), otherwise null. */
  freeTrial: FreeTrialSlot | null;
  /** Returns every reservation of this turn. To be called as soon as the turn cost nothing. */
  releaseReservations: () => Promise<void>;
};

export type ModelCallOptions = {
  supabase: SupabaseClient;
  userId: string;
  /** The account's app_metadata (consent to the transfer to Z.ai, server/consent.ts). */
  appMetadata: unknown;
  m: Messages["api"];
  /**
   * The hourly limit, admins excepted. The caller checks it itself (rateLimit with its own scope and limit): every kind of call
   * counts in its own counter, and tests/guards/rate-limit-scopes.test.ts requires the scope as a literal in the call.
   */
  checkHourlyLimit: () => ReturnType<typeof rateLimit>;
  /** The refusal texts of this kind of call. */
  texts: { tooMany: string; budget: string; notConfigured: string; unavailable: string };
  /**
   * Without a server provider the call answers with a placeholder (stub) in development and only refuses the service in
   * production. Off: a clear refusal in development too. The analysis turns this off because an invented facts list is worse
   * than none.
   */
  stubOutsideProduction: boolean;
  /**
   * Chat and trial run: an account without an own key may use the server key in the free allowance (server/free-trial.ts).
   * `budget` is the refusal when the allowance is used up today. Without the option an account without an own key needs one
   * (byokRequired), so the analysis does not offer the allowance.
   */
  freeTrial?: {
    req: Request;
    budget: string;
    /**
     * Trial run (api/test-run): the hash of the delivered prompt (deliveredPromptHash). Then one trial run per prompt counts
     * instead of a turn, and only for a prompt Finn delivered to the account.
     */
    testRunOf?: { promptHash: string; used: string; accountUsed: string; notDelivered: string };
  };
};

export async function reserveModelCall(opts: ModelCallOptions): Promise<ModelCallAllowance | Response> {
  const { supabase, userId, m, texts } = opts;
  // A read error is neither "no admin" nor "no own key": that would refuse an admin with a hint about an own key or send the
  // turn to the server key. So 503 before any reservation; a refusal costs nothing.
  let profile: Awaited<ReturnType<typeof readProfile>>;
  let override: Awaited<ReturnType<typeof getUserOverride>>;
  try {
    [profile, override] = await Promise.all([readProfile(supabase, userId), getUserOverride(userId)]);
  } catch (err) {
    return unavailable(err, userId, texts.unavailable);
  }
  // Before any reservation, a refusal costs nothing. No fallback to the server key (byok.ts).
  if (override === "unreadable") {
    return problem(409, m.byokUnreadable, { kind: "byokUnreadable" });
  }

  const { plan, isAdmin, limits } = resolvePlan(profile);

  // The slots reserved for this call (free allowance, global daily budget). If the model call itself fails, they go back, so a
  // failed turn uses up nothing for anybody. All must go back on every error path.
  const reservations: (() => Promise<void>)[] = [];
  const releaseReservations = async () => {
    for (const release of reservations) await release();
    reservations.length = 0;
  };

  // In single-instance operation a turn without an own key runs on the operator's endpoint (llm/config.ts): it costs them
  // nothing per call, free allowance and consent do not apply then, as with an own key. Hourly limit and daily budget below
  // stay. Without SELF_HOSTED (promptprinter.app) this is never true.
  let freeTrial: FreeTrialSlot | null = null;
  if (!override && !selfHostedEndpointActive()) {
    const slot = await reserveServerKeyAccess({ ...opts, plan, limit: limits.chatMessages, reservations });
    if (slot instanceof Response) return slot;
    freeTrial = slot;
  }

  // Stundenlimit, Admins ausgenommen. Anonyme Aufrufer kommen nie bis hierher.
  if (!isAdmin) {
    const rl = await opts.checkHourlyLimit();
    if (!rl.allowed) {
      await releaseReservations();
      return rateLimitedProblem(texts.tooMany, rl);
    }
  }

  // Global daily limit for the server key. Every check before it assumes the attacker is a user and limits them individually;
  // this one limits the BILL, whoever drives it through whatever hole. It is the backstop for the next leak nobody has found yet.
  //
  // Only for calls that really spend the server key: a BYOK user runs on their own account, costs the operator nothing and
  // keeps working even if this triggered. The last check before the model, so a call refused earlier uses nothing.
  if (!override) {
    const refused = await reserveDailyBudget(texts.budget, reservations, releaseReservations);
    if (refused) return refused;
  }

  // Without a server provider, do not silently answer with the placeholder. The stub is a feature for development and tests;
  // the whole flow stays testable without a key. In production (missing ZAI_API_KEY/GEMINI_API_KEY, only warned at startup,
  // see assertEnv() in server/env.ts) it would be a silent total outage of the one thing the product does: everyone would get
  // a plausible placeholder answer and nothing would show that something is missing. A BYOK key always bypasses this; it never
  // touches the server's configuration.
  const stubAllowed = opts.stubOutsideProduction && process.env.NODE_ENV !== "production";
  if (!llmConfig() && !override && !stubAllowed) {
    await releaseReservations();
    return problem(503, texts.notConfigured);
  }
  return { override, plan, isAdmin, freeTrial, releaseReservations };
}

/**
 * May this call use the server key without an own key? The refusal as response, a slot in the free allowance, or null
 * (admin: no limit, nothing to reserve).
 *
 * `limit` is `chatMessages` from plans.ts: 0 for every account that is no admin, also for an old row with `plan = 'pro'`
 * (toPlanKey), `Infinity` for admins. There are no values in between.
 */
async function reserveServerKeyAccess(args: ModelCallOptions & {
  plan: string;
  limit: number;
  reservations: (() => Promise<void>)[];
}): Promise<Response | FreeTrialSlot | null> {
  const { appMetadata, m, plan, limit, reservations } = args;
  if (limit <= 0) {
    if (args.freeTrial) return reserveFreeTrialSlot(args, args.freeTrial, reservations);
    // Without the free allowance (analysis) only the own key remains. There is nothing to reserve, and no reason to pay a Redis
    // call for it on every attempt.
    return problem(403, m.byokRequired, { kind: "byokRequired", plan });
  }

  // An admin runs without a limit on the server key. If that runs on Z.ai, they too need the explicit consent to the transfer
  // to Singapore first (server/consent.ts): the transfer is the same. Before any reservation, so a refusal costs nothing. The
  // own key (BYOK) never goes to Z.ai and needs none; without a server key (stub) neither.
  if (llmConfig()?.provider === "zai" && !hasZaiConsent(appMetadata)) {
    return problem(403, m.consentRequired, { kind: "consentRequired" });
  }
  return null;
}

/**
 * The free allowance. First whether anything is left at all (otherwise the key path counts, not the consent), then the
 * consent: until then a refusal costs nothing. Used up means the same path as without an allowance (byokRequired); an empty
 * daily budget gets its own kind so the chat can say it works again tomorrow.
 */
async function reserveFreeTrialSlot(
  args: ModelCallOptions & { plan: string },
  freeTrial: NonNullable<ModelCallOptions["freeTrial"]>,
  reservations: (() => Promise<void>)[]
): Promise<Response | FreeTrialSlot> {
  const { userId, appMetadata, m, plan } = args;
  const byokRequired = (freeTrial: string) => problem(403, m.byokRequired, { kind: "byokRequired", plan, freeTrial });
  // A trial run concerns a prompt the account already has: even the last free prompt may still have one.
  if (!freeTrial.testRunOf) {
    const left = await freePromptsLeft(userId);
    if (left === null) return byokRequired("unavailable");
    if (left <= 0) return byokRequired("exhausted");
  }
  if (llmConfig()?.provider === "zai" && !hasZaiConsent(appMetadata)) {
    return problem(403, m.consentRequired, { kind: "consentRequired" });
  }
  const slot = freeTrial.testRunOf
    ? await reserveFreeTrialTestRun(freeTrial.req, userId, freeTrial.testRunOf.promptHash)
    : await reserveFreeTrialTurn(freeTrial.req, userId);
  if (slot === "used") return problem(403, freeTrial.testRunOf?.used ?? freeTrial.budget, { kind: "testRunUsed", plan });
  if (slot === "accountUsed") {
    return problem(403, freeTrial.testRunOf?.accountUsed ?? freeTrial.budget, { kind: "testRunsUsed", plan });
  }
  if (slot === "notDelivered") {
    return problem(403, freeTrial.testRunOf?.notDelivered ?? freeTrial.budget, { kind: "testRunNotDelivered", plan });
  }
  if (slot === "budget") return problem(403, freeTrial.budget, { kind: "freeTrialBudget", plan });
  if (typeof slot === "string") return byokRequired(slot);
  reservations.push(slot.release);
  return slot;
}

async function reserveDailyBudget(
  budgetText: string,
  reservations: (() => Promise<void>)[],
  releaseReservations: () => Promise<void>
): Promise<Response | null> {
  const budget = await reserveServerKeyCall();
  if (budget && !budget.allowed) {
    await budget.release();
    await releaseReservations();
    return problem(503, budgetText);
  }
  if (budget) reservations.push(budget.release);
  return null;
}

async function readProfile(supabase: SupabaseClient, userId: string) {
  const { data } = orThrow(
    await supabase.from("profiles").select("plan, is_admin").eq("id", userId).maybeSingle(),
    "profiles"
  );
  return data;
}

/** A read error becomes 503 with a log entry; everything else is a programming error and is rethrown. */
function unavailable(err: unknown, userId: string, message: string): Response {
  if (!(err instanceof DatabaseReadError)) throw err;
  captureError("model_call.read_failed", err, { userId });
  return problem(503, message);
}
