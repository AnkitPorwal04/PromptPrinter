/**
 * The write path of "Save prompt" in the chat (components/save-prompt-button.tsx): as a new version of a saved prompt or as a new
 * prompt that records project and chat. Written with the browser client under RLS.
 */
import { derivePromptTitle } from "@/shared/lib/saved-prompts";
import { writeSavedPrompt, type SavedPromptWrite } from "@/shared/lib/saved-prompt-write";
import type { VersionTarget } from "@/shared/lib/prompt-versions";
import type { createClient } from "@/shared/supabase/client";
import { storableText } from "@/shared/lib/storable-text";

export async function saveChatPrompt(
  supabase: ReturnType<typeof createClient>,
  {
    userId,
    prompt,
    versionOf,
    projectId,
    conversationId,
    fallbackTitle,
  }: {
    userId: string;
    prompt: string;
    /** The prompt whose new version is created; null creates a new one. */
    versionOf: VersionTarget | null;
    projectId?: string | null;
    conversationId?: string | null;
    fallbackTitle: string;
  }
): Promise<SavedPromptWrite["status"]> {
  if (versionOf) {
    // The new version replaces the text this chat knows. If a different one stands in the row meanwhile, nothing is written.
    const change = { id: versionOf.id, userId, patch: { prompt }, expectedPrompt: versionOf.prompt };
    return (await writeSavedPrompt(supabase, change)).status;
  }
  const { data, error } = await supabase
    .from("saved_prompts")
    .insert({
      project_id: projectId ?? null,
      conversation_id: conversationId ?? null,
      user_id: userId,
      outputs: { prompt: storableText(prompt), title: derivePromptTitle(prompt, fallbackTitle) },
    })
    .select("id");
  return error || !data?.length ? "failed" : "written";
}
