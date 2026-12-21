import "server-only";

import { randomUUID } from "node:crypto";
import {
  TEXT_MEDIA_TYPE,
  attachmentKindOf,
  base64DecodedLength,
  maxBytesForAttachment,
  sanitizeAttachmentName,
  type AttachmentKind,
  type AttachmentUpload,
} from "@/shared/lib/chat-attachments";
import { MAX_ATTACHMENTS_PER_MESSAGE, MAX_ATTACHMENTS_REQUEST_BYTES } from "@/shared/lib/chat-limits";
import { stripImageMetadata } from "@/features/chat/lib/image-metadata";

// Checking attachments: pure functions, no network and no database. What the browser WANTS to upload it tells the route; what it
// REALLY is (magic bytes, UTF-8, sizes) is decided by this code before anything is stored, and a photo loses its metadata here
// before it is stored and goes to the model provider. attachment-store.ts continues with the names.

export { sniffImageType } from "@/features/chat/lib/image-metadata";

export type AttachmentErrorCode =
  | "unsupported" // format not allowed
  | "invalid" // content doesn't match the format (no image, no UTF-8, no Base64)
  | "tooLarge" // a file above its limit
  | "tooLargeTotal" // all together above a message's limit
  | "tooMany"; // more attachments than allowed

/** An attachment was rejected. The route translates the code into a message. */
export class AttachmentError extends Error {
  constructor(
    readonly code: AttachmentErrorCode,
    readonly attachmentName?: string
  ) {
    super(`attachment rejected: ${code}`);
    this.name = "AttachmentError";
  }
}

export type ValidatedAttachment = {
  /** Becomes the row id, so the caller can find the bytes of its attachments again. */
  id: string;
  name: string;
  kind: AttachmentKind;
  mediaType: string;
  bytes: Buffer;
};

// Strict UTF-8: a file in another encoding (Latin-1, UTF-16) or with binary content should fail here, not end up as garbled
// characters at the model.
const STRICT_UTF8 = new TextDecoder("utf-8", { fatal: true });

function isUtf8Text(bytes: Buffer): boolean {
  try {
    const text = STRICT_UTF8.decode(bytes);
    return !text.includes("\u0000");
  } catch {
    return false;
  }
}

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Checks the attachments of a new message and turns them into bytes.
 *
 * Throws AttachmentError at the first violation: a message with a broken attachment goes entirely or not at all, never "without the
 * one".
 */
export function validateUploads(uploads: readonly AttachmentUpload[]): ValidatedAttachment[] {
  if (uploads.length > MAX_ATTACHMENTS_PER_MESSAGE) throw new AttachmentError("tooMany");

  // Calculate first, then decode: a 50 MB Base64 should be rejected before it sits in memory as a 37 MB buffer.
  const declaredTotal = uploads.reduce((sum, u) => sum + base64DecodedLength(u.data), 0);
  if (declaredTotal > MAX_ATTACHMENTS_REQUEST_BYTES) throw new AttachmentError("tooLargeTotal");

  const out: ValidatedAttachment[] = [];
  let total = 0;
  for (const upload of uploads) {
    const name = sanitizeAttachmentName(upload.name);
    const kind = attachmentKindOf(name);
    if (!kind) throw new AttachmentError("unsupported", name);

    if (upload.data.length % 4 !== 0 || !BASE64_PATTERN.test(upload.data)) {
      throw new AttachmentError("invalid", name);
    }
    const bytes = Buffer.from(upload.data, "base64");
    if (bytes.length === 0) throw new AttachmentError("invalid", name);
    if (bytes.length > maxBytesForAttachment(kind)) throw new AttachmentError("tooLarge", name);

    let mediaType: string;
    let stored = bytes;
    if (kind === "image") {
      // A PNG, JPEG or WebP that can be fully decomposed, stored without its metadata. The browser has already removed it; here once more,
      // because the route doesn't trust it.
      const clean = stripImageMetadata(bytes);
      if (!clean) throw new AttachmentError("invalid", name);
      mediaType = clean.mediaType;
      stored = Buffer.from(clean.bytes.buffer, clean.bytes.byteOffset, clean.bytes.byteLength);
    } else {
      if (!isUtf8Text(bytes)) throw new AttachmentError("invalid", name);
      mediaType = TEXT_MEDIA_TYPE;
    }

    total += bytes.length;
    if (total > MAX_ATTACHMENTS_REQUEST_BYTES) throw new AttachmentError("tooLargeTotal");
    out.push({ id: randomUUID(), name, kind, mediaType, bytes: stored });
  }
  return out;
}
