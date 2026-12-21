import "server-only";

import type { createClient } from "@/server/supabase/server";
import { orThrow } from "@/server/supabase/query";
import { isSavedPromptId } from "@/shared/lib/start-from-prompt";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

/**
 * The text of an own saved prompt for `?from=<id>` (shared/lib/start-from-prompt.ts), otherwise null. It is read with the session
 * (RLS) and additionally only rows of the account (`user_id`). A foreign, deleted or nonsensical id silently yields null: the page
 * starts without prefill and does not reveal whether the id exists.
 */
export async function loadStartPrompt(supabase: ServerClient, userId: string, from: unknown): Promise<string | null> {
  if (!isSavedPromptId(from)) return null;
  const { data } = orThrow(
    await supabase.from("saved_prompts").select("outputs").eq("id", from).eq("user_id", userId).maybeSingle(),
    "saved_prompts"
  );
  const outputs = data?.outputs as { prompt?: unknown } | null | undefined;
  return outputs && typeof outputs.prompt === "string" && outputs.prompt.trim() ? outputs.prompt : null;
}
