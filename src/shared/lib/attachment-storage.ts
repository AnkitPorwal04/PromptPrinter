import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/shared/supabase/database.types";
import { collectStoragePaths, removeAllPaths } from "@/shared/lib/storage-cleanup";

// Where the files of chat attachments live, and how to collect them again.
//
// In shared/ because two features need the same and may not know each other: deleting a chat (chat) and deleting a project
// (projects) both take the objects of their attachments along. Runs in the browser as on the server, with the respective user client.
//
// The order is the same everywhere, and it is the point: FIRST collect the paths, THEN delete the rows (the cascade takes the
// attachment rows along), and ONLY IF that worked remove the objects. Storage objects don't cascade with a row. Before deleting,
// the paths can still be found; after a failed delete the objects must not go, because then the rows still point at them.
//
// Every query sorts by `id`: without a fixed order two pages of the same query may overlap, and the omitted file stays in the bucket.

export const ATTACHMENT_BUCKET = "chat-attachments";

/**
 * If reading fails, the paths read until then come back (at worst none) instead of throwing: a chat should be deletable even when
 * its attachments can't be listed right now (for example before migration 0045). What is left over is found by
 * scripts/reconcile-project-files-storage.mjs --bucket=chat-attachments.
 */
const KEEP_PARTIAL = { keepPartialOnError: true } as const;

/** The paths of all attachments of ONE chat. */
export function attachmentPathsOfConversation(
  supabase: SupabaseClient<Database>,
  userId: string,
  conversationId: string
): Promise<string[]> {
  return collectStoragePaths(
    (from, to) =>
      supabase
        .from("message_attachments")
        .select("storage_path")
        .eq("user_id", userId)
        .eq("conversation_id", conversationId)
        .order("id")
        .range(from, to),
    KEEP_PARTIAL
  );
}

/** The paths of all attachments of all chats of ONE project. */
export function attachmentPathsOfProject(
  supabase: SupabaseClient<Database>,
  userId: string,
  projectId: string
): Promise<string[]> {
  // `conversations!inner`: an inner join over the foreign key so only attachments of chats of this project come back.
  return collectStoragePaths(
    (from, to) =>
      supabase
        .from("message_attachments")
        .select("storage_path, conversations!inner(project_id)")
        .eq("user_id", userId)
        .eq("conversations.project_id", projectId)
        .order("id")
        .range(from, to),
    KEEP_PARTIAL
  );
}

/**
 * Removes the objects, in batches. Never throws: cleaning up is never a reason to let a user's action fail. Returns how many paths
 * stood in batches that didn't go through.
 */
export async function removeAttachmentObjects(
  supabase: SupabaseClient<Database>,
  paths: readonly string[]
): Promise<{ removed: number; failed: number }> {
  if (paths.length === 0) return { removed: 0, failed: 0 };
  return removeAllPaths(
    (batch) => supabase.storage.from(ATTACHMENT_BUCKET).remove(batch),
    [...paths]
  );
}
