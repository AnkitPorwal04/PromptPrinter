/**
 * Changing a saved prompt in the browser (rename, edit text, restore, new version from the chat). Title and text lie together in
 * `saved_prompts.outputs`, and the card or the chat written from may be old (second tab, other device). So every write reads the
 * column fresh, changes only the named fields and doesn't write if the text is now a different one from that on which the change is
 * based: otherwise an outdated text would come back, also under a link for sharing. Milliseconds remain between read and write; the
 * versions before are held by the database as versions (migration 0061).
 */
import type { createClient } from "@/shared/supabase/client";
import type { Json } from "@/shared/supabase/database.types";
import { storableText } from "@/shared/lib/storable-text";

export type SavedPromptWrite =
  /** Written; `prompt` and `title` are the state now standing in the row. */
  | { status: "written"; prompt: string; title: string | null }
  /** The text is no longer the expected one: nothing written. */
  | { status: "changed" }
  /** Read or write failed, or the row no longer exists. */
  | { status: "failed" };

export async function writeSavedPrompt(
  supabase: ReturnType<typeof createClient>,
  {
    id,
    userId,
    patch,
    expectedPrompt,
  }: {
    id: string;
    /** Owner, for the explicit user_id next to RLS (defense in depth). */
    userId: string;
    patch: { prompt?: string; title?: string };
    /** The text on which the change is based; without it (rename) the fresh text counts as set. */
    expectedPrompt?: string;
  }
): Promise<SavedPromptWrite> {
  const { data: row, error: readError } = await supabase
    .from("saved_prompts")
    .select("outputs")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (readError || !row) return { status: "failed" };

  const current = (row.outputs ?? {}) as Record<string, Json | undefined>;
  if (expectedPrompt !== undefined && current.prompt !== expectedPrompt) return { status: "changed" };

  const storable = Object.fromEntries(Object.entries(patch).map(([key, text]) => [key, storableText(text)]));
  const outputs: Record<string, Json | undefined> = { ...current, ...storable };
  const { data, error } = await supabase
    .from("saved_prompts")
    .update({ outputs })
    .eq("id", id)
    .eq("user_id", userId)
    .select("id");
  // An update without a row means: the prompt has been deleted meanwhile. Then claim nothing.
  if (error || !data?.length) return { status: "failed" };

  return {
    status: "written",
    prompt: typeof outputs.prompt === "string" ? outputs.prompt : "",
    title: typeof outputs.title === "string" ? outputs.title : null,
  };
}
