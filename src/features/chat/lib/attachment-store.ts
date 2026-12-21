import "server-only";

import { createAdminClient } from "@/server/supabase/admin";
import type { createClient } from "@/server/supabase/server";
import { removeAllPaths } from "@/shared/lib/storage-cleanup";
import { ATTACHMENT_BUCKET } from "@/shared/lib/attachment-storage";
import type { AttachmentKind, AttachmentView } from "@/shared/lib/chat-attachments";
import type { AttachmentRecord } from "@/features/chat/lib/attachment-model";
import type { ValidatedAttachment } from "@/features/chat/lib/attachment-validation";

// Attachments of chat messages: check, store, look up, clean up.
//
// Everything that moves bytes into the bucket `chat-attachments` or back out stands here and nowhere else. The bucket deliberately
// has no insert policy (migration 0045): writing happens only from here, through the service-role client, after validateUploads
// has checked the content. The browser tells the route what it WANTS to upload; what it REALLY is is decided by this code.

type UserClient = NonNullable<Awaited<ReturnType<typeof createClient>>>;

// The bucket name is in shared/ because deleting a chat and a project (two other features) needs it too.
export { ATTACHMENT_BUCKET };

// Checking is in attachment-validation.ts; the names stay reachable from here.
export { AttachmentError, sniffImageType, validateUploads } from "@/features/chat/lib/attachment-validation";
export type { AttachmentErrorCode, ValidatedAttachment } from "@/features/chat/lib/attachment-validation";

/**
 * How long a signed address for an image preview is valid. A chat page often stays open for hours; with one hour of validity the
 * images in it would be broken after the lunch break. The address was only generated for the owner and expires by itself.
 */
export const SIGNED_URL_TTL_SECONDS = 4 * 60 * 60;

// ─── Ablegen ───────────────────────────────────────────────────────────────

function extensionFor(attachment: ValidatedAttachment): string {
  switch (attachment.mediaType) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    default:
      return "txt";
  }
}

/**
 * Stores the checked attachments of a message: first the objects, then the rows. If anything fails, everything already written goes
 * away again: half a set of attachments is worse than none.
 *
 * Path: {userId}/{conversationId}/{id}.{ext}. Never the user's file name, it stands only in the row and is displayed from there.
 */
export async function storeAttachments(opts: {
  userId: string;
  conversationId: string;
  messageId: string;
  attachments: readonly ValidatedAttachment[];
}): Promise<AttachmentRecord[]> {
  const admin = createAdminClient();
  const records: AttachmentRecord[] = opts.attachments.map((a) => ({
    id: a.id,
    messageId: opts.messageId,
    name: a.name,
    kind: a.kind,
    mediaType: a.mediaType,
    sizeBytes: a.bytes.length,
    storagePath: `${opts.userId}/${opts.conversationId}/${a.id}.${extensionFor(a)}`,
  }));

  const settled = await Promise.allSettled(
    opts.attachments.map(async (a, i) => {
      const { error } = await admin.storage
        .from(ATTACHMENT_BUCKET)
        .upload(records[i].storagePath, a.bytes, { contentType: a.mediaType, upsert: false });
      if (error) throw error;
    })
  );
  const uploaded = records.filter((_, i) => settled[i].status === "fulfilled");
  const failure = settled.find((s): s is PromiseRejectedResult => s.status === "rejected");
  if (failure) {
    await removeStoredObjects(uploaded.map((r) => r.storagePath));
    throw failure.reason;
  }

  const { error } = await admin.from("message_attachments").insert(
    records.map((r) => ({
      id: r.id,
      user_id: opts.userId,
      conversation_id: opts.conversationId,
      message_id: r.messageId,
      name: r.name,
      kind: r.kind,
      media_type: r.mediaType,
      size_bytes: r.sizeBytes,
      storage_path: r.storagePath,
    }))
  );
  if (error) {
    await removeStoredObjects(records.map((r) => r.storagePath));
    throw error;
  }
  return records;
}

/**
 * Clears objects out of the bucket, best effort: a leftover object costs space and is never served (no entry, no signed address),
 * an abort because of a cleanup error would be worse. Orphans are found by scripts/reconcile-project-files-storage.mjs
 * --bucket=chat-attachments.
 */
export async function removeStoredObjects(
  paths: readonly string[]
): Promise<{ removed: number; failed: number }> {
  if (paths.length === 0) return { removed: 0, failed: 0 };
  try {
    const admin = createAdminClient();
    return await removeAllPaths(
      (batch) => admin.storage.from(ATTACHMENT_BUCKET).remove(batch),
      [...paths]
    );
  } catch {
    return { removed: 0, failed: paths.length };
  }
}

// ─── Nachschlagen ──────────────────────────────────────────────────────────

/** How much attachment storage the signed-in account currently uses, in bytes. */
export async function attachmentBytesUsed(supabase: UserClient): Promise<number> {
  const { data, error } = await supabase.rpc("attachment_bytes_used");
  if (error) throw error;
  return Number(data ?? 0);
}

type AttachmentRow = {
  id: string;
  message_id: string;
  name: string;
  kind: string;
  media_type: string;
  size_bytes: number;
  storage_path: string;
};

const ATTACHMENT_COLUMNS = "id, message_id, name, kind, media_type, size_bytes, storage_path";

export function recordFromRow(row: AttachmentRow): AttachmentRecord {
  return {
    id: row.id,
    messageId: row.message_id,
    name: row.name,
    kind: row.kind as AttachmentKind,
    mediaType: row.media_type,
    sizeBytes: row.size_bytes,
    storagePath: row.storage_path,
  };
}

/**
 * The attachments of these messages, in creation order.
 *
 * Narrowed to owner AND conversation: the ids come from the client, so an invented list hits at most own rows of the same chat.
 */
export async function loadAttachmentRecords(
  supabase: UserClient,
  userId: string,
  conversationId: string,
  messageIds: readonly string[]
): Promise<AttachmentRecord[]> {
  if (messageIds.length === 0) return [];
  const { data, error } = await supabase
    .from("message_attachments")
    .select(ATTACHMENT_COLUMNS)
    .eq("user_id", userId)
    .eq("conversation_id", conversationId)
    .in("message_id", [...messageIds])
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []).map(recordFromRow);
}

export function groupByMessage(records: readonly AttachmentRecord[]): Map<string, AttachmentRecord[]> {
  const grouped = new Map<string, AttachmentRecord[]>();
  for (const record of records) {
    const list = grouped.get(record.messageId);
    if (list) list.push(record);
    else grouped.set(record.messageId, [record]);
  }
  return grouped;
}

/** An attachment's bytes, `null` if the object is missing or unreadable. */
export async function downloadAttachment(storagePath: string): Promise<Buffer | null> {
  try {
    const { data, error } = await createAdminClient()
      .storage.from(ATTACHMENT_BUCKET)
      .download(storagePath);
    if (error || !data) return null;
    return Buffer.from(await data.arrayBuffer());
  } catch {
    return null;
  }
}

/** The storage paths of these messages' attachments, for cleaning up. */
export async function collectAttachmentPaths(
  supabase: UserClient,
  userId: string,
  conversationId: string,
  messageIds: readonly string[]
): Promise<string[]> {
  if (messageIds.length === 0) return [];
  const { data, error } = await supabase
    .from("message_attachments")
    .select("storage_path")
    .eq("user_id", userId)
    .eq("conversation_id", conversationId)
    .in("message_id", [...messageIds]);
  if (error) throw error;
  return (data ?? []).map((r) => r.storage_path);
}

/**
 * Attaches the attachments of an edited message to its new version.
 *
 * Called only AFTER the successful turn (see inheritAttachmentsFrom in the schema): if the provider fails, the old message with its
 * attachments stays untouched. Runs through the service-role client because `authenticated` has no update grant on the table (0045),
 * and is still narrowed to owner and conversation.
 */
export async function adoptAttachments(opts: {
  userId: string;
  conversationId: string;
  fromMessageId: string;
  toMessageId: string;
}): Promise<void> {
  const { error } = await createAdminClient()
    .from("message_attachments")
    .update({ message_id: opts.toMessageId })
    .eq("user_id", opts.userId)
    .eq("conversation_id", opts.conversationId)
    .eq("message_id", opts.fromMessageId);
  if (error) throw error;
}

// ─── Anzeigen ──────────────────────────────────────────────────────────────

/**
 * Signed addresses for the image previews: attachment id → address. Images only, a text file has nothing to show. Created with the
 * user client; the bucket's select policy (0045) allows it only for own objects. An error simply leaves the preview out, it must not
 * topple a chat page.
 */
export async function signImageUrls(
  supabase: UserClient,
  records: readonly AttachmentRecord[]
): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  const images = records.filter((r) => r.kind === "image");
  if (images.length === 0) return urls;
  try {
    const { data: signed } = await supabase.storage
      .from(ATTACHMENT_BUCKET)
      .createSignedUrls(
        images.map((r) => r.storagePath),
        SIGNED_URL_TTL_SECONDS
      );
    const byPath = new Map<string, string>();
    for (const entry of signed ?? []) {
      if (entry.path && entry.signedUrl) byPath.set(entry.path, entry.signedUrl);
    }
    for (const record of images) {
      const url = byPath.get(record.storagePath);
      if (url) urls.set(record.id, url);
    }
  } catch {
    // Preview missing, the attachment stays visible as a name.
  }
  return urls;
}

export function toAttachmentView(record: AttachmentRecord, url?: string): AttachmentView {
  return {
    id: record.id,
    name: record.name,
    kind: record.kind,
    mediaType: record.mediaType,
    sizeBytes: record.sizeBytes,
    ...(url ? { url } : {}),
  };
}
