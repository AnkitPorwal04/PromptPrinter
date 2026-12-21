import { NextResponse } from "next/server";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { denied } from "@/server/security/security-log";
import { bearerToken } from "@/server/supabase/bearer";
import { createClientForRequest } from "@/server/supabase/server";
import { orThrow } from "@/server/supabase/query";
import { hasZaiConsent } from "@/server/consent";
import { llmConfig, selfHostedEndpointActive } from "@/server/llm";
import { failoverEnabled } from "@/server/llm-failover";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { requestT } from "@/server/i18n";
import { CLI_PROBLEMS } from "@/server/cli-login/messages";
import { checkCliSession } from "@/server/cli-login/sessions";
import { requiresOwnKey, resolvePlan } from "@/shared/lib/plans";
import { freePromptsLeft as freePromptsLeftOf } from "@/server/free-trial";
import { captureError } from "@/shared/lib/observability";

export const runtime = "nodejs";

// The terminal asks on start who is signed in and whether the next turn can run at all. So the hint about the missing key or the
// consent stands in the start screen and not only as an error after the first idea, as with the chat pages (getNeedsOwnKey). Only
// read, and only by bearer: in the browser the page already knows all of that. `getUser()` at the auth server decides, a deleted
// account is thus out at once. The key itself stays untouched, only `provider` is read. The rate limit per address stands before
// the auth server and only slows abuse.
const RATE_LIMIT = { limit: 60, windowMs: 10 * 60 * 1000 };

export async function GET(req: Request) {
  const m = requestT(req).t.api;

  const rl = await rateLimit(rateLimitKey(req, "cli-me"), RATE_LIMIT);
  if (!rl.allowed) return rateLimitedProblem(m.tooManyRequests, rl);

  const token = bearerToken(req);
  if (!token) return denied("cli-me", problem(401, CLI_PROBLEMS.unauthorized, { kind: "unauthorized" }));

  try {
    const supabase = await createClientForRequest(req);
    const { data } = await supabase.auth.getUser();
    const user = data.user;
    if (!user) return denied("cli-me", problem(401, CLI_PROBLEMS.unauthorized, { kind: "unauthorized" }));
    // As in the chat: bearer applies only to a registered terminal up to its maximum age, the auth server doesn't know that.
    if ((await checkCliSession(token)) !== "ok") return denied("cli-me", problem(401, CLI_PROBLEMS.unauthorized, { kind: "unauthorized" }));

    const [profile, keys] = await Promise.all([
      supabase.from("profiles").select("plan, is_admin").eq("id", user.id).maybeSingle(),
      supabase.from("user_api_keys").select("provider").eq("user_id", user.id).limit(1),
    ]);
    const { plan, isAdmin } = resolvePlan(orThrow(profile, "profiles").data);
    const hasOwnKey = (orThrow(keys, "user_api_keys").data?.length ?? 0) > 0;
    // Free without key chats in the free allowance as long as it lasts (server/free-trial.ts). In single operation no plan limit
    // applies to the operator's endpoint (server/model-call.ts).
    const onFreeTrial = !selfHostedEndpointActive() && requiresOwnKey(plan, isAdmin, hasOwnKey);
    const freePromptsLeft = onFreeTrial ? ((await freePromptsLeftOf(user.id)) ?? 0) : null;
    const needsOwnKey = onFreeTrial && freePromptsLeft === 0;
    const provider = llmConfig()?.provider;
    // The recipient of a turn on the server key, named in the terminal before `/pp --kontext`: an identifier, never address, model or
    // key. Only Z.ai is named, and only without a fallback provider to which the same text could go. If the field is missing, the
    // terminal names the recipient neutrally.
    const serverModel = provider === "zai" && !failoverEnabled() ? "zai" : null;

    return NextResponse.json(
      {
        email: user.email ?? null,
        plan,
        hasOwnKey,
        needsOwnKey,
        ...(freePromptsLeft === null ? {} : { freePromptsLeft }),
        // The same condition as in the chat (model-call.ts): only whoever really runs on Z.ai must consent.
        needsConsent: !hasOwnKey && !needsOwnKey && provider === "zai" && !hasZaiConsent(user.app_metadata),
        ...(serverModel ? { serverModel } : {}),
      },
      { headers: { "cache-control": "no-store" } }
    );
  } catch (err) {
    captureError("cli.me_failed", err);
    return problem(503, CLI_PROBLEMS.unavailable, { kind: "unavailable" });
  }
}
