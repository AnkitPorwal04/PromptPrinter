import "server-only";

import type { Tables } from "@/shared/supabase/database.types";
import { cache } from "react";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/server/supabase/server";
import { orThrow } from "@/server/supabase/query";
import { requiresOwnKey, resolvePlan } from "@/shared/lib/plans";
import { freePromptsLeft } from "@/server/free-trial";
import { selfHostedEndpointActive } from "@/server/llm";

// The one place that asks per request for the signed-in user and their profile.
//
// One call of a project chat page used to run through four layers that all fetched the same thing again:
//
//   Proxy               1x getUser()
//   (app)/layout        1x getUser() + profiles + conversations + projects
//   (workspace)/layout  getProject() (1x getUser() + 1 query) + 4 queries
//   chats/[cid]/page    1x getUser() + profiles(display_name) + 3 queries
//
// Around 15 round trips, four of them redundant getUser() calls plus a doubly fetched profiles.display_name. The layers
// themselves necessarily run one after another (within a layer everything is already parallel); it just ran too often.
//
// Why React `cache()` and not an own store: `cache()` is scoped **per request**: React keeps the store in the request context, not
// in the module. Two simultaneous requests of two users share nothing, which is the obvious worry with a cache of auth data and the
// reason there is NO module-level Map here. A module cache would live per process on a server and be exactly the expensive mistake.
//
// Deliberately NOT used in the API routes: they carry the cost and limit checks, the auth call is a single one there anyway, and a
// change of behaviour on the product's hottest path gains nothing.

/** Everything any page needs from the profile, as one query. */
export type SessionProfile = Pick<Tables<"profiles">, "plan" | "is_admin" | "display_name" | "settings">;

/**
 * The signed-in user, fetched at most once per request.
 *
 * Returns `null` instead of throwing: callers decide whether that is a `redirect("/login")` (layouts), a 404 or a quiet no-op.
 */
export const getSessionUser = cache(async (): Promise<User | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

/**
 * The signed-in user's profile, at most once per request.
 *
 * Deliberately fetches the union of all columns any page needs (`plan`/`is_admin` for limits, `display_name` for display,
 * `settings` and others for the language). It is exactly one row; two queries with two columns each cost more than one with five as
 * soon as they sit on different render layers and so run one after another.
 *
 * RLS narrows it to the owner; the explicit `.eq("id", …)` is the second line (CLAUDE.md's defense-in-depth rule). `profiles.id` IS
 * the user id, so there is no extra `user_id` here.
 */
export const getSessionProfile = cache(async (): Promise<SessionProfile | null> => {
  const user = await getSessionUser();
  if (!user) return null;

  const supabase = await createClient();
  // A read error is NOT "no profile" (that would mean "no admin"): it throws, and the page shows its error page.
  const { data } = orThrow(
    await supabase
      .from("profiles")
      .select("plan, is_admin, display_name, settings")
      .eq("id", user.id)
      .maybeSingle(),
    "profiles"
  );

  return data ?? null;
});

/**
 * Does the signed-in user need their own key before they can chat?
 *
 * An account that is no admin has only the free allowance on the server key (plans.ts, server/free-trial.ts); without a stored key
 * and with the allowance used up, /api/chat answers it with 403 `byokRequired`. The chat pages ask this up front so the hint is
 * already in the empty chat.
 *
 * Reads only `provider`, which is in `authenticated`'s SELECT allowlist (0020/0030); the key itself stays untouched. Every row
 * counts, exactly as in getUserOverride (byok.ts), which also takes every row.
 */
const getKeyState = cache(async (): Promise<{ needsKey: boolean; freePromptsLeft: number | null }> => {
  const outside = { needsKey: false, freePromptsLeft: null };
  const user = await getSessionUser();
  if (!user) return outside;
  // In single-instance operation every account chats on the operator's endpoint, with no plan limit (server/model-call.ts).
  if (selfHostedEndpointActive()) return outside;

  const profile = await getSessionProfile();
  const { plan, isAdmin } = resolvePlan(profile);
  // Admins run without a limit on the server key, no query needed.
  if (!requiresOwnKey(plan, isAdmin, false)) return outside;

  const supabase = await createClient();
  const { data } = orThrow(
    await supabase.from("user_api_keys").select("provider").eq("user_id", user.id).limit(1),
    "user_api_keys"
  );

  if (!requiresOwnKey(plan, isAdmin, (data?.length ?? 0) > 0)) return outside;

  // Free without a key: as long as the free allowance lasts, the chat runs without a key (server/free-trial.ts).
  const left = await freePromptsLeft(user.id);
  return left !== null && left > 0 ? { needsKey: false, freePromptsLeft: left } : { needsKey: true, freePromptsLeft: null };
});

export const getNeedsOwnKey = cache(async (): Promise<boolean> => (await getKeyState()).needsKey);

/** Free prompts the account still has; null if it does not chat in the free allowance. */
export const getFreePromptsLeft = cache(async (): Promise<number | null> => (await getKeyState()).freePromptsLeft);
