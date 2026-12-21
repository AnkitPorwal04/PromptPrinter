import type { AttachRejection } from "@/features/chat/hooks/use-attachments";
import type { DraftAttachment } from "@/features/chat/lib/prepare-attachment";
import {
  MAX_ATTACHMENT_IMAGE_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_ATTACHMENTS_REQUEST_BYTES,
} from "@/shared/lib/chat-limits";
import { formatBytes, type AttachmentView } from "@/shared/lib/chat-attachments";
import { fmt, plural } from "@/shared/i18n/format";
import type { Messages } from "@/shared/i18n/messages/de";
import type { Locale } from "@/shared/i18n/locales";

// The small pure building blocks <Chat> needs: the shape of a message in the interface and on the wire, the rejection texts for
// attachments, the waiting-time wording.

// A stable id per message (real DB id for history loaded from the server,
// a client-generated one for anything created during this session) is the
// React key below, an always-appending list would tolerate the array index
// too, but a stable id survives if the transcript is ever edited/trimmed.
export type Msg = {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** Photos and files a user message brought along. */
  attachments?: AttachmentView[];
  /** A reply that is not complete (`done.truncated`). Only in the running view (truncated-replies.ts). */
  truncated?: boolean;
};

// How a draft attachment looks on the sent message: the same bytes as a data: address, no network. After a reload the previews come
// from the server (signed addresses); until then it is these.
export function viewOf(draft: DraftAttachment): AttachmentView {
  return {
    id: draft.id,
    name: draft.name,
    kind: draft.kind,
    mediaType: draft.mediaType,
    sizeBytes: draft.sizeBytes,
    ...(draft.previewUrl ? { url: draft.previewUrl } : {}),
  };
}

// Only the NEW message carries bytes along. Older messages carry their row id, the server looks their attachments up itself, and the
// history never has to send images back and forth.
export function toWire(message: Msg, uploads?: DraftAttachment[]) {
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    ...(uploads && uploads.length > 0
      ? { attachments: uploads.map((u) => ({ name: u.name, mediaType: u.mediaType, data: u.data })) }
      : {}),
  };
}

export function describeRejection(r: AttachRejection, m: Messages["chat"], intlTag: string): string {
  switch (r.reason) {
    case "unsupported":
      return fmt(m.attachUnsupported, { name: r.name });
    case "tooLarge":
      return fmt(m.attachTooLarge, {
        name: r.name,
        max: formatBytes(r.maxBytes ?? MAX_ATTACHMENT_IMAGE_BYTES, intlTag),
      });
    case "notText":
      return fmt(m.attachNotText, { name: r.name });
    case "unreadable":
      return fmt(m.attachUnreadable, { name: r.name });
    case "limit":
      return fmt(m.attachLimit, { max: MAX_ATTACHMENTS_PER_MESSAGE });
    case "totalTooLarge":
      return fmt(m.attachTotalTooLarge, {
        max: formatBytes(MAX_ATTACHMENTS_REQUEST_BYTES, intlTag),
      });
  }
}

/** How long a notice about a rejected attachment stays. */
export const ATTACH_NOTICE_MS = 8000;

// Distinguishes an explicit "error" SSE event (the route/provider reporting a
// real, actionable failure — rate-limited, model unavailable) from any other
// exception the catch block sees (a network drop, a rejected body read). Both
// can happen after text already accumulated, but only the former means the
// reply itself is bad; the latter means the connection died
// while a perfectly good reply was in flight, and should be kept, not discarded.
export class StreamProtocolError extends Error {}

// "in 2 Minuten" reads better than "in 118 Sekunden"; below a minute the exact
// number is the useful part.
export function formatRetryDelay(seconds: number, m: Messages["chat"], locale: Locale): string {
  if (seconds < 60) return plural(m.retrySeconds, Math.max(1, Math.ceil(seconds)), locale);
  return plural(m.retryMinutes, Math.ceil(seconds / 60), locale);
}
