import { ALLOWED_FILE_EXTENSIONS, fileKind } from "@/shared/lib/file-kinds";
import {
  MAX_ATTACHMENT_IMAGE_BYTES,
  MAX_ATTACHMENT_TEXT_BYTES,
} from "@/shared/lib/chat-limits";
import { storableText } from "@/shared/lib/storable-text";

// Size figures of the attachments: the same function as everywhere in the app.
export { formatBytes } from "@/shared/lib/utils";

// Attachments of a chat message: what browser and server share about them.
//
// Two kinds, no more ("Add photos or files"):
//   * "image": png/jpeg/webp. Goes to a sighted model as an image.
//   * "text":  everything from the file list (file-kinds.ts) that is plain text, so docs, configuration and code. Goes into the
//              conversation as text.
// Lockfiles count as text here and get the text limit: an 800 KB package-lock is useless as a chat attachment (Finn only reads the
// beginning anyway, see ATTACHMENT_TEXT_CHARS_PER_FILE) and belongs in a project.

export type AttachmentKind = "image" | "text";

export const IMAGE_MEDIA_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type ImageMediaType = (typeof IMAGE_MEDIA_TYPES)[number];

/** Text attachments are always stored as plain text, never with the type the browser claims. */
export const TEXT_MEDIA_TYPE = "text/plain";

/** What the browser offers in the file picker: all extensions plus the three image types. */
export const ATTACHMENT_ACCEPT = [...ALLOWED_FILE_EXTENSIONS, ...IMAGE_MEDIA_TYPES].join(",");

/** An attachment as the browser sends it with the new message. */
export type AttachmentUpload = {
  name: string;
  mediaType: string;
  /** Base64, without the `data:` prefix. */
  data: string;
};

/**
 * A stored attachment as the interface shows it. `url` is a signed address for loaded messages (it expires), a `data:` address of
 * the bytes already at hand for messages from this session.
 */
export type AttachmentView = {
  id: string;
  name: string;
  kind: AttachmentKind;
  mediaType: string;
  sizeBytes: number;
  url?: string;
};

export function attachmentKindOf(filename: string): AttachmentKind | null {
  const kind = fileKind(filename);
  if (kind === "image") return "image";
  if (kind === "text" || kind === "lockfile") return "text";
  return null;
}

export function maxBytesForAttachment(kind: AttachmentKind): number {
  return kind === "image" ? MAX_ATTACHMENT_IMAGE_BYTES : MAX_ATTACHMENT_TEXT_BYTES;
}

/**
 * A file name one can show, store and show the model without worry: only the last path part, no control characters, plain spaces, at
 * most 255 characters (the column limit). The name is the only user input on an attachment that runs as text all the way to the model.
 */
export function sanitizeAttachmentName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  const capped = storableText(cleaned.length > 255 ? cleaned.slice(-255) : cleaned);
  return capped || "Datei";
}

/** Length of the decoded bytes, without decoding. */
export function base64DecodedLength(base64: string): number {
  const len = base64.length;
  if (len === 0) return 0;
  let padding = 0;
  if (base64.endsWith("==")) padding = 2;
  else if (base64.endsWith("=")) padding = 1;
  return Math.floor((len * 3) / 4) - padding;
}
