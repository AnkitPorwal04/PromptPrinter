import "server-only";

import { decrypt, encrypt } from "@/server/security/crypto";
import { createAdminClient } from "@/server/supabase/admin";
import { orThrow } from "@/server/supabase/query";
import { captureError } from "@/shared/lib/observability";
import type { createClient } from "@/server/supabase/server";
import type { ByokProvider, LlmOverride } from "@/server/llm";
import type { CustomProviderMeta } from "@/shared/lib/byok-types";

type SupabaseServerClient = NonNullable<Awaited<ReturnType<typeof createClient>>>;

/** What a key is stored for: a named provider or an own endpoint with name, address and model. */
export type ByokTarget =
  | { provider: "anthropic" | "openai" | "gemini" }
  | { provider: "custom"; label: string; baseUrl: string; model: string };

/** A row for user_api_keys. Always all columns: for a named provider the endpoint's are null. */
export type ByokRow = {
  user_id: string;
  provider: ByokTarget["provider"];
  encrypted_key: string;
  label: string | null;
  base_url: string | null;
  model: string | null;
};

/** Encrypts the key for exactly this row. Throws without API_KEY_ENCRYPTION_SECRET (server/security/crypto.ts). */
export function byokRow(userId: string, apiKey: string, target: ByokTarget): ByokRow {
  const custom = target.provider === "custom" ? target : null;
  return {
    user_id: userId,
    provider: target.provider,
    encrypted_key: encrypt(apiKey, { userId, provider: target.provider }),
    label: custom?.label ?? null,
    base_url: custom?.baseUrl ?? null,
    model: custom?.model ?? null,
  };
}

/**
 * user_api_keys is only written here, with the service-role key (migration 0060 revokes write rights from authenticated):
 * otherwise the second factor and the trial call of api/settings/api-key could be bypassed through the Data API, e.g. by
 * pointing a custom key's base_url at a foreign host. The key bypasses RLS, so the user_id of the verified session is in
 * every row and every filter. If it is missing, an error comes back as from the database, and the route answers 500 instead
 * of writing with the session.
 */
async function writeAsServer(
  write: (admin: ReturnType<typeof createAdminClient>) => PromiseLike<{ error: unknown }>
): Promise<{ error: unknown }> {
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch (err) {
    return { error: err };
  }
  const { error } = await write(admin);
  return { error };
}

/** Creates the key or replaces it: one row per account and provider. */
export function saveByokRow(row: ByokRow): Promise<{ error: unknown }> {
  return writeAsServer((admin) => admin.from("user_api_keys").upsert(row, { onConflict: "user_id,provider" }));
}

/** Makes this provider's key active and all others of the account inactive, in one statement (migration 0059). */
export function activateByokProvider(userId: string, provider: string): Promise<{ error: unknown }> {
  return writeAsServer((admin) =>
    admin.rpc("set_active_byok_provider_for", { target_user: userId, target_provider: provider })
  );
}

/**
 * Removes this provider's key; if it is the active one, the trigger from migration 0030 makes the oldest remaining one
 * active. `removed` says whether there was a row: only then does an entry belong in the security log.
 */
export async function removeByokRow(userId: string, provider: string): Promise<{ error: unknown; removed: boolean }> {
  let removed = false;
  const { error } = await writeAsServer(async (admin) => {
    const result = await admin
      .from("user_api_keys")
      .delete()
      .eq("user_id", userId)
      .eq("provider", provider)
      .select("provider");
    removed = !result.error && (result.data?.length ?? 0) > 0;
    return result;
  });
  return { error, removed };
}

/**
 * A signed-in user's stored BYOK key, ready to pass as chatComplete's `override`, or null if they haven't configured one.
 *
 * "unreadable" means: there is a row, but it cannot be used (wrong API_KEY_ENCRYPTION_SECRET, rotation without PREVIOUS,
 * broken row). Callers then refuse with their own message and deliberately do not fall back to the server key: the account
 * chose its own key, and a silent switch would only show up on the bill.
 *
 * `encrypted_key` is read through the service-role admin client: migration 0020 revoked that column from the
 * `authenticated` role, which request-scoped clients run as, so this is the one place that legitimately needs the
 * ciphertext. The owner condition stays an explicit `.eq("user_id", userId)` rather than relying on RLS, since the admin
 * client bypasses RLS entirely (defence in depth, like every other user-scoped query here).
 *
 * `is_active` (migration 0030) makes the choice of key explicit and user-owned, and a partial unique index guarantees at
 * most one per user. The created_at tiebreak is purely a safety net for a row set that somehow has none active; it can only
 * be reached if the migration's backfill and the delete-promotion trigger both failed to apply.
 */
export async function getUserOverride(userId: string): Promise<LlmOverride | null | "unreadable"> {
  // A read error is NOT "no own key": the turn would otherwise run on the server key (cost at the operator) or be refused.
  // It throws DatabaseReadError, and the caller answers 503.
  const { data } = orThrow(
    await createAdminClient()
      .from("user_api_keys")
      .select("provider, encrypted_key, base_url, model")
      .eq("user_id", userId)
      .order("is_active", { ascending: false })
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
    "user_api_keys"
  );
  if (!data) return null;

  const provider = data.provider as ByokProvider;
  try {
    const apiKey = decrypt(data.encrypted_key as string, { userId, provider });
    if (provider === "custom") {
      const baseUrl = data.base_url as string | null;
      const model = data.model as string | null;
      // The DB constraint guarantees these alongside provider='custom'; a
      // null here means the row is inconsistent.
      if (!baseUrl || !model) throw new Error("custom row without base_url or model");
      return { provider: "custom", apiKey, baseUrl, model };
    }
    return { provider, apiKey };
  } catch (err) {
    captureError("byok.key_unreadable", err, { userId, provider });
    return "unreadable";
  }
}

/** Which BYOK providers this user has configured, for the settings UI. */
export async function getConfiguredProviders(
  supabase: SupabaseServerClient,
  userId: string
): Promise<ByokProvider[]> {
  const { data } = orThrow(
    await supabase.from("user_api_keys").select("provider").eq("user_id", userId),
    "user_api_keys"
  );
  return (data ?? []).map((r) => r.provider as ByokProvider);
}

/**
 * Everything the settings show about an account's keys, from ONE query: which providers are stored, which one really serves
 * the chats (`activeProvider`, otherwise several keys would look equally "connected" while one silently wins) and name,
 * address and model of the own endpoint. Never the key: it is read with the user's client, whose column rights (migrations
 * 0020 and 0030) do not allow `encrypted_key`.
 */
export async function getByokOverview(
  supabase: SupabaseServerClient,
  userId: string
): Promise<{
  configuredProviders: ByokProvider[];
  activeProvider: ByokProvider | null;
  customProvider: CustomProviderMeta | null;
}> {
  const { data } = orThrow(
    await supabase
      .from("user_api_keys")
      .select("provider, is_active, label, base_url, model")
      .eq("user_id", userId),
    "user_api_keys"
  );
  const rows = data ?? [];
  const custom = rows.find((row) => row.provider === "custom");
  return {
    configuredProviders: rows.map((row) => row.provider as ByokProvider),
    activeProvider: (rows.find((row) => row.is_active)?.provider as ByokProvider | undefined) ?? null,
    // An endpoint without name, address or model is none.
    customProvider:
      custom?.label && custom.base_url && custom.model
        ? { label: custom.label, baseUrl: custom.base_url, model: custom.model }
        : null,
  };
}
