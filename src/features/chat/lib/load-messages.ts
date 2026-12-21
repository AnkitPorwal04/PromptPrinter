import "server-only";

import type { createClient } from "@/server/supabase/server";
import { MESSAGE_LOAD_LIMIT } from "@/shared/lib/chat-limits";
import type { AttachmentView } from "@/shared/lib/chat-attachments";
import {
  recordFromRow,
  signImageUrls,
  toAttachmentView,
} from "@/features/chat/lib/attachment-store";
import type { AttachmentRecord } from "@/features/chat/lib/attachment-model";
import { orThrow } from "@/server/supabase/query";
import { captureError } from "@/shared/lib/observability";

// A chat's stored history as the chat pages need it: messages, their attachments on the user messages, a signed address for the
// preview on the images.
//
// Both chat pages (global and project) used to load the same query each on its own. Since attachments exist, more hangs on it, so it
// now stands in one place.

type UserClient = NonNullable<Awaited<ReturnType<typeof createClient>>>;

export type LoadedMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  attachments?: AttachmentView[];
};

type AttachmentRow = {
  id: string;
  name: string;
  kind: string;
  media_type: string;
  size_bytes: number;
  storage_path: string;
};

type MessageRow = {
  id: string;
  role: string;
  content: string;
  message_attachments?: AttachmentRow[] | null;
};

export async function loadConversationMessages(
  supabase: UserClient,
  userId: string,
  conversationId: string
): Promise<LoadedMessage[]> {
  // Newest first + limit, then reversed below: an ascending query + limit would keep the OLDEST rows on a long chat, cutting off
  // exactly the turns the user is mid-conversation with. With the attachments in one query (PostgREST embed over the foreign key).
  const embedded = await supabase
    .from("messages")
    .select(
      "id, role, content, message_attachments(id, name, kind, media_type, size_bytes, storage_path)"
    )
    .eq("conversation_id", conversationId)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .order("created_at", { referencedTable: "message_attachments", ascending: true })
    .limit(MESSAGE_LOAD_LIMIT);

  let rows: MessageRow[] | null = embedded.data;
  if (embedded.error || !rows) {
    // Without the table (migration 0045 not yet applied) the embed already fails, and with it the whole query. The chat must open
    // anyway: messages without attachments are better than an empty page. If the plain query fails too, it throws: an existing chat must
    // not appear empty.
    if (embedded.error) captureError("chat.messages_embed_failed", embedded.error, { conversationId });
    const plain = await supabase
      .from("messages")
      .select("id, role, content")
      .eq("conversation_id", conversationId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(MESSAGE_LOAD_LIMIT);
    rows = orThrow(plain, "messages").data;
  }

  const chronological = (rows ?? []).slice().reverse();

  const records: AttachmentRecord[] = chronological.flatMap((m) =>
    (m.message_attachments ?? []).map((a) => recordFromRow({ ...a, message_id: m.id }))
  );
  const urls = await signImageUrls(supabase, records);

  return chronological.map((m) => {
    const own = records.filter((r) => r.messageId === m.id);
    return {
      id: m.id,
      role: m.role as LoadedMessage["role"],
      content: m.content,
      ...(own.length > 0 ? { attachments: own.map((r) => toAttachmentView(r, urls.get(r.id))) } : {}),
    };
  });
}
