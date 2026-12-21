import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GUIDE_CHAPTERS, GUIDE_INDEX } from "@/features/marketing/lib/guide-nav";
import { GUIDE_ART_SIZE } from "./guide-art";

// The guide's Finn scenes: every file exists, is square at the size next/image is told, stays small enough for a phone, and none
// lies around unused.

const DIR = join(process.cwd(), "public", "guide");
const ART = [GUIDE_INDEX.art, ...GUIDE_CHAPTERS.map((chapter) => chapter.art)];
const MAX_BYTES = 80 * 1024;

/** Width and height from the header of a WebP file with alpha channel (VP8X). */
function webpSize(file: string): { width: number; height: number } {
  const bytes = readFileSync(file);
  expect(bytes.subarray(0, 4).toString(), file).toBe("RIFF");
  expect(bytes.subarray(8, 16).toString(), file).toBe("WEBPVP8X");
  return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
}

describe("Finn-Szenen der Anleitung", () => {
  it("jede Seite hat ihre eigene Szene", () => {
    const sources = ART.map((art) => art.src);
    expect(new Set(sources).size).toBe(sources.length);
    for (const art of ART) {
      expect(art.src).toMatch(/^\/guide\/finn-[a-z]+\.webp$/);
      expect(art.alt).toMatch(/^Finn\b/);
    }
  });

  it.each(ART)("$src: vorhanden, quadratisch, klein", (art) => {
    const file = join(process.cwd(), "public", art.src);
    expect(webpSize(file)).toEqual({ width: GUIDE_ART_SIZE, height: GUIDE_ART_SIZE });
    expect(statSync(file).size).toBeLessThanOrEqual(MAX_BYTES);
  });

  it("keine Datei unter public/guide/ bleibt ungenutzt", () => {
    const used = new Set(ART.map((art) => art.src.replace("/guide/", "")));
    expect(readdirSync(DIR).filter((name) => !used.has(name))).toEqual([]);
  });
});
