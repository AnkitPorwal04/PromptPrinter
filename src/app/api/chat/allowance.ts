import { reserveModelCall, type ModelCallAllowance } from "@/server/model-call";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import type { Messages } from "@/shared/i18n/messages/de";
import type { SupabaseClient } from "./gate";

// Steps 3 to 4c of POST /api/chat: access to the server key (free allowance or admin), hourly limit, the server key's daily
// budget, production lock. The chain itself stands in server/model-call.ts (trial run and memory analysis call the same); only
// the chat's options stand here. The reservations come into being here, and EVERY exit of this step returns what had been
// reserved up to then (releaseReservations). The order is part of the contract: free allowance, then hourly limit, then budget
// (last check before the model), then production lock. route.exits.test.ts pins it.

/** The user's own key (BYOK) or null, the place in the free allowance or null, plus the return of all reservations. */
export type Allowance = Pick<ModelCallAllowance, "override" | "freeTrial" | "releaseReservations">;

export async function reserveAllowance(args: {
  req: Request;
  supabase: SupabaseClient;
  userId: string;
  /** The account's app_metadata (consent to the transfer to Z.ai, server/consent.ts). */
  appMetadata: unknown;
  m: Messages["api"];
}): Promise<Allowance | Response> {
  const { req, userId, m } = args;
  // Chat is chattier than a single call, the limit accordingly generous.
  return reserveModelCall({
    supabase: args.supabase,
    userId,
    appMetadata: args.appMetadata,
    m,
    checkHourlyLimit: () => rateLimit(rateLimitKey(req, "chat", userId), { limit: 120, windowMs: 60 * 60 * 1000 }),
    texts: {
      tooMany: m.tooManyRequests,
      budget: m.chatBudget,
      notConfigured: m.chatNotConfigured,
      unavailable: m.chatUnavailable,
    },
    stubOutsideProduction: true,
    // An account without its own key gets the free allowance here (server/free-trial.ts), the trial run its own.
    freeTrial: { req, budget: m.freeTrialBudget },
  });
}
