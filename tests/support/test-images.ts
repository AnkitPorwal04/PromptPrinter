import { readFileSync } from "node:fs";
import { join } from "node:path";
import { crc32 } from "node:zlib";

/**
 * Real small images for the metadata tests (src/features/chat/lib/image-metadata.ts), in tests/support/images/. Generated with the
 * sharp that Next brings (libvips with libexif, libpng and libwebp), so not with the code they test. The metadata name a device
 * (TestCam T-1000) and a shooting location (47° 22' 12.34" N, 8° 32' 56.78" E), as Exif and, where given, once more as XMP:
 *   plain.jpg, plain.png, plain.webp   16 × 12 pixels, gradient, without metadata
 *   gps.jpg, gps.png, gps.webp         the same pixels with Exif and XMP (PNG: Exif as eXIf, XMP as zTXt)
 *   gps-rotated.jpg                    Exif with location and rotation 6 (90° clockwise), plus a colour profile
 *   plain-progressive.jpg              40 × 30 pixels of noise, progressive (ten scans, masked 0xFF bytes)
 *   gps-progressive.jpg                the same pixels with Exif and XMP
 *   gps-animated.webp                  two frames as an animation, Exif with location
 * plain.jpg and gps.jpg (likewise PNG and the two progressive ones) differ only in the metadata segments.
 */
export function testImage(name: string): Buffer<ArrayBuffer> {
  return readFileSync(join(process.cwd(), "tests/support/images", name));
}

/** The string by which device and location are recognised in the test images, as text or in Exif. */
export const METADATA_MARKERS = ["TestCam", "T-1000", "GPSLatitude"] as const;

export const ascii = (text: string) => Buffer.from(text, "latin1");

// ─── JPEG ─────────────────────────────────────────────────────────────────

export type JpegSegment = { marker: number; payload: Buffer };

/** The segments before the first scan (without SOI), as they stand in the file. */
export function jpegSegments(bytes: Buffer): JpegSegment[] {
  const out: JpegSegment[] = [];
  for (let p = 2; p + 4 <= bytes.length && bytes[p] === 0xff; ) {
    const marker = bytes[p + 1];
    const length = bytes.readUInt16BE(p + 2);
    out.push({ marker, payload: bytes.subarray(p + 4, p + 2 + length) });
    if (marker === 0xda) break;
    p += 2 + length;
  }
  return out;
}

/** Everything from the first scan: the encoded image data with all that stands between further scans, up to the end. */
export function fromFirstScan(bytes: Buffer): Buffer {
  let p = 2;
  while (bytes[p + 1] !== 0xda) p += 2 + bytes.readUInt16BE(p + 2);
  return bytes.subarray(p);
}

/** A segment as it stands in the file: 0xFF, marker, length, content. */
export function jpegSegment(marker: number, payload: Buffer): Buffer {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
}

/** The same file with further segments directly after SOI. */
export function withJpegSegments(jpeg: Buffer, ...segments: Buffer[]): Buffer {
  return Buffer.concat([jpeg.subarray(0, 2), ...segments, jpeg.subarray(2)]);
}

/** An Exif segment with exactly one entry in the first IFD: the rotation, in the given byte order. */
export function exifWithOrientation(value: number, order: "II" | "MM", type = 3): Buffer {
  const tiff = Buffer.alloc(8 + 2 + 12 + 4);
  const little = order === "II";
  tiff.write(order, 0, "latin1");
  const u16 = (v: number, at: number) => (little ? tiff.writeUInt16LE(v, at) : tiff.writeUInt16BE(v, at));
  const u32 = (v: number, at: number) => (little ? tiff.writeUInt32LE(v, at) : tiff.writeUInt32BE(v, at));
  u16(42, 2);
  u32(8, 4);
  u16(1, 8);
  u16(0x0112, 10);
  u16(type, 12);
  u32(1, 14);
  u16(value, 18);
  return jpegSegment(0xe1, Buffer.concat([ascii("Exif\0\0"), tiff]));
}

/** The rotation an Exif segment carries, read as a viewer reads it; `null` without an entry. */
export function orientationOf(payload: Buffer): number | null {
  const tiff = payload.subarray(6);
  const little = tiff.toString("latin1", 0, 2) === "II";
  const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const ifd = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  for (let i = 0; i < u16(ifd); i++) {
    const entry = ifd + 2 + i * 12;
    if (u16(entry) === 0x0112) return u16(entry + 8);
  }
  return null;
}

// ─── PNG ──────────────────────────────────────────────────────────────────

/** A chunk with a correct checksum. */
export function pngChunk(type: string, data: Buffer = Buffer.alloc(0)): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

/** The types of the chunks, in order. */
export function pngChunkTypes(bytes: Buffer): string[] {
  const out: string[] = [];
  for (let p = 8; p + 12 <= bytes.length; ) {
    const type = bytes.toString("latin1", p + 4, p + 8);
    out.push(type);
    p += 12 + bytes.readUInt32BE(p);
    if (type === "IEND") break;
  }
  return out;
}

/** The same file with further chunks directly after IHDR. */
export function withPngChunks(png: Buffer, ...chunks: Buffer[]): Buffer {
  const afterIhdr = 8 + 12 + png.readUInt32BE(8);
  return Buffer.concat([png.subarray(0, afterIhdr), ...chunks, png.subarray(afterIhdr)]);
}

/** A valid PNG of exactly `size` bytes: plain.png with a private filler chunk that removal takes away. */
export function pngOfSize(size: number): Buffer {
  const plain = testImage("plain.png");
  const filler = size - plain.length - 12;
  if (filler < 0) throw new Error(`Ein PNG hat mindestens ${plain.length + 12} Bytes`);
  return withPngChunks(plain, pngChunk("prVt", Buffer.alloc(filler, 1)));
}

// ─── WebP ─────────────────────────────────────────────────────────────────

export type RiffChunk = { type: string; data: Buffer };

/** The chunks in the RIFF container, without padding bytes. */
export function webpChunks(bytes: Buffer): RiffChunk[] {
  const out: RiffChunk[] = [];
  const end = 8 + bytes.readUInt32LE(4);
  for (let p = 12; p + 8 <= end; ) {
    const size = bytes.readUInt32LE(p + 4);
    out.push({ type: bytes.toString("latin1", p, p + 4), data: bytes.subarray(p + 8, p + 8 + size) });
    p += 8 + size + (size % 2);
  }
  return out;
}

/** A chunk including the padding byte for odd length. */
export function riffChunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.write(type, 0, "latin1");
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
}

/** A WebP container from these chunks, with the correct RIFF size. */
export function webpOf(...chunks: Buffer[]): Buffer {
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(4 + body.length, 4);
  head.write("WEBP", 8, "latin1");
  return Buffer.concat([head, body]);
}
