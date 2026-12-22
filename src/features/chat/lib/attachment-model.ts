import "server-only";

import type { AnalysisImage } from "@/server/llm";
import type { AttachmentKind } from "@/shared/lib/chat-attachments";
import {
  ATTACHMENT_TEXT_CHARS_PER_FILE,
  ATTACHMENT_TEXT_CHARS_TOTAL,
  MAX_MODEL_IMAGES,
} from "@/shared/lib/chat-limits";
import { cutText } from "@/shared/lib/storable-text";

// What of a conversation's attachments goes along with ONE model call.
//
// The attachments live permanently in the chat (bucket + message_attachments), but the model doesn't get them permanently: it pays
// for every byte again on every turn as long as the message is in the history, and "don't burn credits" is this product's promise.
// So a budget applies, distributed from the newest to the oldest:
//
//   * at most MAX_MODEL_IMAGES images in total,
//   * at most ATTACHMENT_TEXT_CHARS_TOTAL characters of file text in total, and at most ATTACHMENT_TEXT_CHARS_PER_FILE per file.
//
// The newest message therefore always gets its attachments completely (they fit the limits because a message carries at most
// MAX_ATTACHMENTS_PER_MESSAGE), older ones only as far as anything is left. What drops out doesn't drop out silently: the model gets
// a line saying it was there. Without it the model would answer about an image from an earlier message as if it had never existed,
// or invent details about it.
//
// Pure and without database/storage: the bytes are fetched by `load`, which the caller passes in. That makes the whole budget logic
// testable without mocks.

/** What the database knows about an attachment. */
export type AttachmentRecord = {
  id: string;
  messageId: string;
  name: string;
  kind: AttachmentKind;
  mediaType: string;
  sizeBytes: number;
  storagePath: string;
};

/** The result for ONE message: text blocks to append and images. */
export type ModelAttachments = {
  /** Ready-formatted blocks (file text, notices), in attachment order. */
  blocks: string[];
  images: AnalysisImage[];
};

/** Fetches an attachment's bytes, `null` if the object is (no longer) there. */
export type LoadAttachment = (record: AttachmentRecord) => Promise<Buffer | null>;

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * The file text, packed so that it can't free itself from the packaging. An attachment is material the user brought along, no
 * instruction to Finn (see "Context safety" in system-prompt.ts): the tags make the boundary visible, and a closing tag IN the file
 * text is defused, otherwise a file could "end" there and keep talking like a user message.
 */
export function renderTextBlock(name: string, text: string, truncated: boolean): string {
  const safe = text.replace(/<\/attached_file/gi, "<\\/attached_file");
  const flag = truncated ? ' truncated="true"' : "";
  return `<attached_file name="${escapeAttribute(name)}"${flag}>\n${safe}\n</attached_file>`;
}

/** An image gets a line with the name so Finn can say "your screenshot". */
export function renderImageBlock(name: string): string {
  return `<attached_image name="${escapeAttribute(name)}"/>`;
}

/** The notice for an attachment that doesn't go along this time. */
export function renderOmittedBlock(name: string, kind: AttachmentKind): string {
  const noun = kind === "image" ? "image" : "file";
  return `[Attached ${noun} "${escapeAttribute(name)}" is not available to you in this turn.]`;
}

function decodeText(bytes: Buffer): string {
  const text = bytes.toString("utf8");
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Distributes the budget and fetches what fits.
 *
 * `newestFirst` is the order of the message ids from newest to oldest; only these ids appear. Messages without attachments are
 * missing from the result.
 */
export async function resolveModelAttachments(opts: {
  recordsByMessage: ReadonlyMap<string, AttachmentRecord[]>;
  newestFirst: readonly string[];
  load: LoadAttachment;
}): Promise<Map<string, ModelAttachments>> {
  const result = new Map<string, ModelAttachments>();
  let imagesLeft = MAX_MODEL_IMAGES;
  let textCharsLeft = ATTACHMENT_TEXT_CHARS_TOTAL;

  for (const messageId of opts.newestFirst) {
    const records = opts.recordsByMessage.get(messageId);
    if (!records || records.length === 0) continue;

    const entry: ModelAttachments = { blocks: [], images: [] };
    for (const record of records) {
      if (record.kind === "image") {
        if (imagesLeft <= 0) {
          entry.blocks.push(renderOmittedBlock(record.name, "image"));
          continue;
        }
        const bytes = await opts.load(record);
        if (!bytes) {
          entry.blocks.push(renderOmittedBlock(record.name, "image"));
          continue;
        }
        imagesLeft -= 1;
        entry.images.push({ mediaType: record.mediaType, base64: bytes.toString("base64") });
        entry.blocks.push(renderImageBlock(record.name));
        continue;
      }

      if (textCharsLeft <= 0) {
        entry.blocks.push(renderOmittedBlock(record.name, "text"));
        continue;
      }
      const bytes = await opts.load(record);
      if (!bytes) {
        entry.blocks.push(renderOmittedBlock(record.name, "text"));
        continue;
      }
      const full = decodeText(bytes);
      const allowed = Math.min(ATTACHMENT_TEXT_CHARS_PER_FILE, textCharsLeft);
      const truncated = full.length > allowed;
      const text = truncated ? cutText(full, allowed) : full;
      textCharsLeft -= text.length;
      entry.blocks.push(renderTextBlock(record.name, text, truncated));
    }

    if (entry.blocks.length > 0 || entry.images.length > 0) result.set(messageId, entry);
  }

  return result;
}

/** Appends the attachment blocks to the message text, separated by a blank line. */
export function withAttachmentBlocks(content: string, blocks: readonly string[]): string {
  return blocks.length === 0 ? content : `${content}\n\n${blocks.join("\n\n")}`;
}
