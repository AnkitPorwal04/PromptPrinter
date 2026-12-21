import type { ImageMediaType } from "@/shared/lib/chat-attachments";

// Photos without metadata. What a camera or an image program writes into the file beyond the image (Exif with location, device and
// time, XMP, IPTC, comments, Content Credentials) Finn never needs. It should neither sit in storage nor go to the model provider.
// The browser removes it before uploading (prepare-attachment.ts), the server once more before it stores (attachment-validation.ts):
// it doesn't trust the browser, and a tab with older code still sends the originals.
//
// Whole segments and chunks are removed, the image data stays byte for byte. So no re-encoding: no quality loss, the file only gets
// smaller, an animated PNG or WebP stays animated. What stays is on a positive list and belongs to displaying (colour profile,
// transparency, animation, pixel density); anything unknown drops out, as does everything after the end of the image (the video of a
// motion photo, further appended images). Of Exif only the rotation stays in JPEG: a phone stores a portrait photo sideways and
// writes the rotation along, without it the image would lie on its side. PNG and WebP practically never carry it, so Exif drops out
// completely there.
//
// If a file can't be fully decomposed, the result is `null`: the browser then re-encodes it through the canvas, which leaves only the
// pixels anyway, and the server doesn't accept it.

export type CleanImage = { mediaType: ImageMediaType; bytes: Uint8Array<ArrayBuffer> };

const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0));

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const RIFF = ascii("RIFF");
const WEBP = ascii("WEBP");

function startsWith(bytes: Uint8Array, prefix: readonly number[], at = 0): boolean {
  return bytes.length >= at + prefix.length && prefix.every((byte, i) => bytes[at + i] === byte);
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const fourcc = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));

function concat(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/**
 * Which image is this, by its bytes?
 *
 * The type the browser states doesn't count: it goes to the AI provider and determines the Content-Type the object is served with. A
 * file that claims to be a PNG and isn't one is rejected instead of passed on.
 */
export function sniffImageType(bytes: Uint8Array): ImageMediaType | null {
  if (startsWith(bytes, PNG_SIGNATURE)) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, RIFF) && startsWith(bytes, WEBP, 8)) return "image/webp";
  return null;
}

/** The image without metadata, as new bytes. `null` if it isn't a fully readable PNG, JPEG or WebP. */
export function stripImageMetadata(bytes: Uint8Array): CleanImage | null {
  const mediaType = sniffImageType(bytes);
  if (!mediaType) return null;
  const clean =
    mediaType === "image/jpeg" ? stripJpeg(bytes) : mediaType === "image/png" ? stripPng(bytes) : stripWebp(bytes);
  return clean ? { mediaType, bytes: clean } : null;
}

// JPEG: segments (0xFF, marker, length, content) up to the first scan (SOS), behind it the encoded image data up to the next marker.
// For progressive images further segments and scans alternate, the image ends with EOI.

const EOI = 0xd9;
const SOS = 0xda;
const TEM = 0x01;
const APP0 = 0xe0;
const APP1 = 0xe1;
const APP2 = 0xe2;
const APP14 = 0xee;
const APP15 = 0xef;
const COM = 0xfe;
const EXIF_HEADER = [...ascii("Exif"), 0, 0];
const ICC_PROFILE = [...ascii("ICC_PROFILE"), 0];
const ADOBE = ascii("Adobe");
const ORIENTATION_TAG = 0x0112;

const isRestart = (marker: number) => marker >= 0xd0 && marker <= 0xd7;

/** Everything stays that is no application segment and no comment, plus three application segments for display. */
function keepsJpegSegment(marker: number, payload: Uint8Array): boolean {
  if (marker === COM) return false;
  if (marker < APP0 || marker > APP15) return true;
  if (marker === APP0) return true; // JFIF: pixel density, at most a thumbnail of the same image
  if (marker === APP2) return startsWith(payload, ICC_PROFILE); // the colour profile, not MPF with further images
  if (marker === APP14) return startsWith(payload, ADOBE); // how the colours are encoded (RGB, CMYK)
  return false;
}

/** Where the encoded image data from `from` ends: at the next marker that doesn't belong to it. -1 if none follows. */
function scanEnd(bytes: Uint8Array, from: number): number {
  for (let p = from; p + 1 < bytes.length; p++) {
    if (bytes[p] !== 0xff) continue;
    const next = bytes[p + 1];
    // 0xFF 0x00 is a masked data byte, RST0 to RST7 belong to the data, 0xFF 0xFF pads before a marker.
    if (next === 0x00 || next === 0xff || isRestart(next)) continue;
    return p;
  }
  return -1;
}

/** The rotation from Exif (tag 0x0112 in the first IFD), `null` if none is readable. */
function exifOrientation(payload: Uint8Array): number | null {
  if (!startsWith(payload, EXIF_HEADER)) return null;
  const tiff = payload.subarray(EXIF_HEADER.length);
  if (tiff.length < 8) return null;
  const little = tiff[0] === 0x49 && tiff[1] === 0x49;
  if (!little && !(tiff[0] === 0x4d && tiff[1] === 0x4d)) return null;
  const data = view(tiff);
  if (data.getUint16(2, little) !== 42) return null;
  const ifd = data.getUint32(4, little);
  if (ifd + 2 > tiff.length) return null;
  const count = data.getUint16(ifd, little);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > tiff.length) return null;
    if (data.getUint16(entry, little) !== ORIENTATION_TAG) continue;
    const value = data.getUint16(entry + 8, little);
    return data.getUint16(entry + 2, little) === 3 && value >= 1 && value <= 8 ? value : null;
  }
  return null;
}

/** An Exif segment that carries only the rotation: TIFF in big endian, one IFD with one entry (SHORT, one value). */
function orientationSegment(orientation: number): Uint8Array {
  return Uint8Array.of(
    0xff, APP1, 0x00, 0x22, // marker, length 34
    ...EXIF_HEADER,
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // "MM", 42, erstes IFD ab Byte 8
    0x00, 0x01, // one entry
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00 // no further IFD
  );
}

function stripJpeg(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let orientation: { value: number; at: number } | null = null;
  let scanned = false;
  for (let p = 2; ; ) {
    if (bytes[p] !== 0xff) return null;
    while (bytes[p + 1] === 0xff) p++; // padding bytes before the marker
    const marker = bytes[p + 1];
    if (marker === undefined) return null;
    if (marker === EOI) {
      if (!scanned) return null;
      parts.push(bytes.subarray(p, p + 2));
      break; // What comes after doesn't belong to the image.
    }
    if (marker === TEM) {
      parts.push(bytes.subarray(p, p + 2));
      p += 2;
      continue;
    }
    if (marker === 0x00 || marker === 0xd8 || isRestart(marker) || p + 4 > bytes.length) return null;
    const length = (bytes[p + 2] << 8) | bytes[p + 3];
    const end = p + 2 + length;
    if (length < 2 || end > bytes.length) return null;
    const payload = bytes.subarray(p + 4, end);
    if (marker === SOS) {
      const dataEnd = scanEnd(bytes, end);
      if (dataEnd < 0) return null;
      parts.push(bytes.subarray(p, dataEnd));
      scanned = true;
      p = dataEnd;
      continue;
    }
    if (keepsJpegSegment(marker, payload)) {
      parts.push(bytes.subarray(p, end));
    } else if (marker === APP1 && !orientation) {
      const value = exifOrientation(payload);
      if (value !== null) orientation = { value, at: parts.length };
    }
    p = end;
  }
  // The rotation takes the place of the old Exif segment; 1 means "upright" and needs none.
  if (orientation && orientation.value !== 1) parts.splice(orientation.at, 0, orientationSegment(orientation.value));
  return concat(parts);
}

// PNG: after the signature come chunks: length, type, content, checksum. An upper-case letter first means critical, without it the
// image can't be read. Of the rest, those that belong to display stay; text (tEXt, zTXt, iTXt, XMP among them), eXIf, tIME and
// anything unknown drop out.

const PNG_KEPT_ANCILLARY = new Set([
  "tRNS", // Transparenz
  "gAMA", "cHRM", "sRGB", "iCCP", "cICP", "mDCV", "cLLI", "sBIT", // Farbe
  "bKGD", "hIST", "sPLT", "pHYs", // Hintergrund, Palette, Pixeldichte
  "acTL", "fcTL", "fdAT", // Animation (APNG)
]);

function stripPng(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const data = view(bytes);
  const parts: Uint8Array[] = [bytes.subarray(0, PNG_SIGNATURE.length)];
  for (let p = PNG_SIGNATURE.length; p + 12 <= bytes.length; ) {
    const type = fourcc(bytes, p + 4);
    const end = p + 12 + data.getUint32(p);
    if (!/^[A-Za-z]{4}$/.test(type) || end > bytes.length) return null;
    if (p === PNG_SIGNATURE.length && type !== "IHDR") return null;
    const critical = (bytes[p + 4] & 0x20) === 0;
    if (critical || PNG_KEPT_ANCILLARY.has(type)) parts.push(bytes.subarray(p, end));
    if (type === "IEND") return concat(parts); // What comes after doesn't belong to the image.
    p = end;
  }
  return null;
}

// WebP: a RIFF container: "RIFF", size, "WEBP", then chunks (type, size, content, padded to even length). In the extended format two
// bits in the header (VP8X) say whether Exif and XMP follow; they go with their chunks.

const WEBP_KEPT = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP"]);
const VP8X_EXIF = 0x08;
const VP8X_XMP = 0x04;

function stripWebp(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const data = view(bytes);
  const riffEnd = 8 + data.getUint32(4, true);
  if (riffEnd <= 12 || riffEnd > bytes.length) return null;
  const parts: Uint8Array[] = [];
  for (let p = 12; p < riffEnd; ) {
    if (p + 8 > riffEnd) return null;
    const type = fourcc(bytes, p);
    const size = data.getUint32(p + 4, true);
    const end = p + 8 + size;
    if (end > riffEnd) return null;
    if (p === 12 && type !== "VP8 " && type !== "VP8L" && type !== "VP8X") return null;
    if (WEBP_KEPT.has(type)) {
      if (type === "VP8X") {
        if (size < 10) return null;
        // A copy: Buffer.slice shares memory, so the input wouldn't stay as it was otherwise.
        const header = new Uint8Array(bytes.subarray(p, end));
        header[8] &= ~(VP8X_EXIF | VP8X_XMP);
        parts.push(header);
      } else {
        parts.push(bytes.subarray(p, end));
      }
      if (size % 2 === 1) parts.push(new Uint8Array(1));
    }
    p = end + (size % 2);
  }
  const body = concat(parts);
  const out = new Uint8Array(12 + body.length);
  out.set(bytes.subarray(0, 12));
  view(out).setUint32(4, 4 + body.length, true);
  out.set(body, 12);
  return out; // What comes after the RIFF container doesn't belong to the image.
}
