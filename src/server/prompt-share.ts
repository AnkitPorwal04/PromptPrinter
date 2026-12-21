import "server-only";

import { randomBytes } from "node:crypto";
import { createAdminClient } from "@/server/supabase/admin";
import { orThrow } from "@/server/supabase/query";

// Sharing a saved prompt by link (table prompt_shares, migration 0057). The token is 24 random bytes in base64url, 32
// characters, as the database check requires. It is written and read only here, with the service role: the public page
// /shared/<token> has no session, and `anon` has no rights on the table. It only gets title and text, never anything about
// the person behind it.

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/;

export function newShareToken(): string {
  return randomBytes(24).toString("base64url");
}

/** Only what looks like a token reaches the database at all. */
export function isShareToken(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

export type SharedPrompt = { title: string; content: string; sharedAt: string };

/** Title and text of the shared prompt, or null (no token of this form, revoked, deleted). */
export async function loadSharedPrompt(token: string): Promise<SharedPrompt | null> {
  if (!isShareToken(token)) return null;
  const { data } = orThrow(
    await createAdminClient()
      .from("prompt_shares")
      .select("created_at, saved_prompts(outputs)")
      .eq("token", token)
      .maybeSingle(),
    "prompt_shares"
  );
  const outputs = data?.saved_prompts?.outputs as { prompt?: unknown; title?: unknown } | null | undefined;
  if (!data || !outputs || typeof outputs.prompt !== "string" || !outputs.prompt.trim()) return null;
  return {
    title: typeof outputs.title === "string" && outputs.title.trim() ? outputs.title.trim() : "",
    content: outputs.prompt,
    sharedAt: data.created_at,
  };
}

/** The token of a share of the account for this prompt, or null. */
export async function shareTokenFor(userId: string, promptId: string): Promise<string | null> {
  const { data } = orThrow(
    await createAdminClient()
      .from("prompt_shares")
      .select("token")
      .eq("prompt_id", promptId)
      .eq("user_id", userId)
      .maybeSingle(),
    "prompt_shares"
  );
  return data?.token ?? null;
}

/**
 * Shares the prompt and returns the token (`created`: newly made); if it is already shared, the same token. The composite
 * foreign key in the database only lets the prompt's owner through.
 */
export async function createShare(userId: string, promptId: string): Promise<{ token: string; created: boolean }> {
  const existing = await shareTokenFor(userId, promptId);
  if (existing) return { token: existing, created: false };
  const token = newShareToken();
  const { error } = await createAdminClient()
    .from("prompt_shares")
    .insert({ token, prompt_id: promptId, user_id: userId });
  if (error) {
    // Two clicks at the same time: the second hits the uniqueness of prompt_id and takes the first one's token.
    if (error.code === "23505") {
      const raced = await shareTokenFor(userId, promptId);
      if (raced) return { token: raced, created: false };
    }
    throw error;
  }
  return { token, created: true };
}

/** Revokes the share; the link leads nowhere afterwards. Returns whether there was one. */
export async function revokeShare(userId: string, promptId: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from("prompt_shares")
    .delete()
    .eq("prompt_id", promptId)
    .eq("user_id", userId)
    .select("token");
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}
