import { attachmentKindOf, type AttachmentKind } from "@/shared/lib/chat-attachments";
import {
  MAX_ATTACHMENT_IMAGE_BYTES,
  MAX_ATTACHMENT_IMAGE_EDGE,
  MAX_ATTACHMENT_TEXT_BYTES,
} from "@/shared/lib/chat-limits";
import { stripImageMetadata } from "@/features/chat/lib/image-metadata";

// Turns a file the user selected into an attachment the route accepts: format checked, images scaled down and without metadata
// (such as the location), text confirmed as UTF-8.
//
// All of this in the browser, BEFORE anything is uploaded. The route checks the same again (attachment-store.ts, it doesn't trust
// the browser), but the user should learn "doesn't work" at the moment they select the file, not only after sending a message.

/**
 * Largest photo that is read at all. A phone photo is 3-8 MB and is scaled down anyway, but loading a 200 MB image into memory only
 * to shrink it to 300 KB is a crash with a run-up.
 */
export const MAX_IMAGE_SOURCE_BYTES = 25 * 1024 * 1024;

/** An attachment as it waits in the composer and is sent with the message. */
export type DraftAttachment = {
  id: string;
  name: string;
  kind: AttachmentKind;
  mediaType: string;
  sizeBytes: number;
  /** Base64, without `data:` prefix. What the route receives. */
  data: string;
  /** Images: the same bytes as a `data:` address for the preview (the CSP allows `data:`). */
  previewUrl?: string;
};

export type RejectReason = "unsupported" | "tooLarge" | "notText" | "unreadable";

export type PrepareResult =
  | { ok: true; attachment: DraftAttachment }
  | { ok: false; reason: RejectReason; maxBytes?: number };

/** The browser capabilities the processing needs. Replaceable for tests (jsdom has no canvas). */
export type PrepareDeps = {
  /** Decodes an image and returns dimensions and a drawing surface for it. */
  decodeImage: (file: File) => Promise<DecodedImage>;
  /** Reads a blob as Base64 (without prefix). */
  toBase64: (blob: Blob) => Promise<string>;
};

export type DecodedImage = {
  width: number;
  height: number;
  /** Draws the image at `width` x `height` and encodes it as JPEG at the given quality. */
  encodeJpeg: (width: number, height: number, quality: number) => Promise<Blob | null>;
  close: () => void;
};

/** Scales (width, height) so that the longest edge is at most `maxEdge` long. Never enlarges. */
export function fitWithin(
  width: number,
  height: number,
  maxEdge: number
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height };
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Steps in which a too-large image is reduced further: first only the quality, then the edge length too. A screenshot with a lot of
 * text stays readable as long as the edge doesn't fall below ~1000 px.
 */
const ENCODE_STEPS = [
  { quality: 0.85, scale: 1 },
  { quality: 0.72, scale: 1 },
  { quality: 0.6, scale: 0.8 },
  { quality: 0.5, scale: 0.65 },
] as const;

/** Name after re-encoding: screen.png becomes screen.jpg, so name and content fit together. */
export function jpegName(name: string): string {
  return /\.(png|webp|jpe?g)$/i.test(name) ? name.replace(/\.(png|webp|jpe?g)$/i, ".jpg") : `${name}.jpg`;
}

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function previewOf(mediaType: string, data: string): string {
  return `data:${mediaType};base64,${data}`;
}

async function prepareImage(file: File, deps: PrepareDeps): Promise<PrepareResult> {
  if (file.size > MAX_IMAGE_SOURCE_BYTES) {
    return { ok: false, reason: "tooLarge", maxBytes: MAX_IMAGE_SOURCE_BYTES };
  }

  let decoded: DecodedImage;
  try {
    decoded = await deps.decodeImage(file);
  } catch {
    return { ok: false, reason: "unreadable" };
  }

  try {
    const target = fitWithin(decoded.width, decoded.height, MAX_ATTACHMENT_IMAGE_EDGE);
    const untouched = target.width === decoded.width && target.height === decoded.height;

    // Small enough: don't re-encode, a sharp PNG would otherwise become lossy for no reason. Only the metadata comes out
    // (image-metadata.ts), the type comes from the bytes. What can't be fully decomposed is re-encoded by the path below, which leaves
    // only the pixels anyway.
    if (untouched && file.size <= MAX_ATTACHMENT_IMAGE_BYTES) {
      const clean = stripImageMetadata(new Uint8Array(await file.arrayBuffer()));
      if (clean) {
        const data = await deps.toBase64(new Blob([clean.bytes], { type: clean.mediaType }));
        return {
          ok: true,
          attachment: {
            id: newId(),
            name: file.name,
            kind: "image",
            mediaType: clean.mediaType,
            sizeBytes: clean.bytes.length,
            data,
            previewUrl: previewOf(clean.mediaType, data),
          },
        };
      }
    }

    for (const step of ENCODE_STEPS) {
      const blob = await decoded.encodeJpeg(
        Math.max(1, Math.round(target.width * step.scale)),
        Math.max(1, Math.round(target.height * step.scale)),
        step.quality
      );
      if (!blob) return { ok: false, reason: "unreadable" };
      if (blob.size > MAX_ATTACHMENT_IMAGE_BYTES) continue;
      const data = await deps.toBase64(blob);
      return {
        ok: true,
        attachment: {
          id: newId(),
          name: jpegName(file.name),
          kind: "image",
          mediaType: "image/jpeg",
          sizeBytes: blob.size,
          data,
          previewUrl: previewOf("image/jpeg", data),
        },
      };
    }
    return { ok: false, reason: "tooLarge", maxBytes: MAX_ATTACHMENT_IMAGE_BYTES };
  } catch {
    return { ok: false, reason: "unreadable" };
  } finally {
    decoded.close();
  }
}

async function prepareText(file: File, deps: PrepareDeps): Promise<PrepareResult> {
  if (file.size > MAX_ATTACHMENT_TEXT_BYTES) {
    return { ok: false, reason: "tooLarge", maxBytes: MAX_ATTACHMENT_TEXT_BYTES };
  }
  try {
    // The same rule as on the server: strict UTF-8, no NUL byte.
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    if (text.includes("\u0000")) return { ok: false, reason: "notText" };
  } catch {
    return { ok: false, reason: "notText" };
  }
  try {
    return {
      ok: true,
      attachment: {
        id: newId(),
        name: file.name,
        kind: "text",
        mediaType: "text/plain",
        sizeBytes: file.size,
        data: await deps.toBase64(file),
      },
    };
  } catch {
    return { ok: false, reason: "unreadable" };
  }
}

/** The real browser capabilities. */
export const browserDeps: PrepareDeps = {
  async decodeImage(file) {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return {
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close(),
      encodeJpeg: (width, height, quality) =>
        new Promise((resolve) => {
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) return resolve(null);
          // JPEG has no transparency: without a white background it turns black.
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(bitmap, 0, 0, width, height);
          canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
        }),
    };
  },
  toBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error ?? new Error("read failed"));
      reader.onload = () => {
        const result = String(reader.result);
        resolve(result.slice(result.indexOf(",") + 1));
      };
      reader.readAsDataURL(blob);
    });
  },
};

/** Turns a selected file into an attachment, or says why not. */
export async function prepareAttachment(
  file: File,
  deps: PrepareDeps = browserDeps
): Promise<PrepareResult> {
  const kind = attachmentKindOf(file.name);
  if (!kind) return { ok: false, reason: "unsupported" };
  return kind === "image" ? prepareImage(file, deps) : prepareText(file, deps);
}
