import "server-only";

import type { createClient } from "@/server/supabase/server";
import type { LlmMessage } from "@/server/llm";
import type { ChatMessage } from "@/shared/lib/schemas";
import { captureError } from "@/shared/lib/observability";
import { isUuid } from "@/shared/lib/uuid";
import {
  downloadAttachment,
  groupByMessage,
  loadAttachmentRecords,
} from "@/features/chat/lib/attachment-store";
import {
  resolveModelAttachments,
  withAttachmentBlocks,
  type AttachmentRecord,
} from "@/features/chat/lib/attachment-model";

// Turns a request's history into what the model sees: the same text as before, except that user messages bring their attachments.
//
// The attachments do NOT come from the request (except the new message, which the server has just stored itself) but from the
// database: the client sends only the row ids of its messages, and the server looks the attachments up. A browser therefore can't
// slip the model anything that isn't stored as a real attachment of its own chat, and the history never has to send images back and
// forth.

type UserClient = NonNullable<Awaited<ReturnType<typeof createClient>>>;

/** What remains of a turn's attachments for telemetry and tests. */
export type HistoryStats = { images: number; files: number };

export async function buildModelHistory(opts: {
  supabase: UserClient;
  userId: string;
  conversationId: string;
  /** The window that goes to the model (already cut to the last messages). */
  window: readonly ChatMessage[];
  /**
   * Row id of the NEW message of this turn. `null` when regenerating: there is no new row, the last message is an existing one and
   * carries its real id in the request.
   */
  newMessageId: string | null;
  /**
   * Edited message: row id of the old version whose attachments the new version takes over. They point to the new row only after the
   * successful turn, but for this model call they already hang on it.
   */
  inheritFrom?: string;
  /** Bytes the server stored itself in this turn, by attachment id. */
  preloaded?: ReadonlyMap<string, Buffer>;
}): Promise<{ messages: LlmMessage[]; stats: HistoryStats }> {
  const lastIndex = opts.window.length - 1;

  // A message's key for the attachment lookup: its real row id, or none (an invalid/missing id means: no attachments).
  const keyOf = (message: ChatMessage, index: number): string | null => {
    if (message.role !== "user") return null;
    const id = index === lastIndex ? (opts.newMessageId ?? message.id) : message.id;
    return id && isUuid(id) ? id : null;
  };

  const keys = opts.window.map(keyOf);
  const lookupIds = new Set(keys.filter((k): k is string => k !== null));
  if (opts.inheritFrom) lookupIds.add(opts.inheritFrom);

  let records: AttachmentRecord[] = [];
  if (lookupIds.size > 0) {
    try {
      records = await loadAttachmentRecords(opts.supabase, opts.userId, opts.conversationId, [
        ...lookupIds,
      ]);
    } catch (err) {
      // A turn without its attachments is bad, a turn that doesn't happen at all is worse: the chat continues, Finn sees only the text this
      // time. It stays observable through the alert channel (so a migration 0045 that wasn't applied shows up before a user reports it).
      captureError("chat.attachments_lookup_failed", err, { userId: opts.userId });
    }
  }

  // The old version's attachments belong to the last message for this turn.
  const lastKey = keys[lastIndex];
  const recordsByMessage = groupByMessage(
    opts.inheritFrom && lastKey
      ? records.map((r) => (r.messageId === opts.inheritFrom ? { ...r, messageId: lastKey } : r))
      : records
  );

  const newestFirst = keys.filter((k): k is string => k !== null).reverse();
  const resolved = await resolveModelAttachments({
    recordsByMessage,
    newestFirst,
    load: async (record) => opts.preloaded?.get(record.id) ?? downloadAttachment(record.storagePath),
  });

  const stats: HistoryStats = { images: 0, files: 0 };
  const messages = opts.window.map((message, index): LlmMessage => {
    const key = keys[index];
    const extra = key ? resolved.get(key) : undefined;
    if (!extra) return { role: message.role, content: message.content };
    stats.images += extra.images.length;
    stats.files += extra.blocks.length - extra.images.length;
    return {
      role: message.role,
      content: withAttachmentBlocks(message.content, extra.blocks),
      ...(extra.images.length > 0 ? { images: extra.images } : {}),
    };
  });

  return { messages, stats };
}
