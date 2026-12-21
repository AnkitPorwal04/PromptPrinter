// Checks after `next build` that the pages' CSS lies in exactly one file.
// Turbopack puts src/app/globals.css, the Tailwind utilities and the fonts' CSS (next/font) into one file only up to about 100 KB
// uncompressed. Above that the font CSS comes as a second stylesheet, and every stylesheet in the <head> blocks the first frame:
// Lighthouse mobile showed about 250 ms later FCP and LCP on the start page.
// If the check trips: delete unused rules from globals.css, or, if the second file is wanted, adjust this check deliberately.
// Usage: node scripts/check-css-chunks.mjs [directory], default .next/static/chunks.

import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Judges the CSS files of a build.
 * @param {{ name: string, bytes: number }[]} files
 * @returns {{ ok: boolean, message: string }}
 */
export function evaluateCssChunks(files) {
  const list = files.map((f) => `  ${f.name}  ${f.bytes} Bytes`).join("\n");
  if (files.length === 0) {
    return { ok: false, message: "Keine .css-Datei im Build gefunden. Lief `next build` vorher?" };
  }
  if (files.length > 1) {
    return {
      ok: false,
      message:
        `${files.length} Stylesheets statt einem, jedes blockiert das erste Bild:\n${list}\n` +
        "Vermutlich liegt das CSS über der Grenze, bis zu der Turbopack zusammenlegt (rund 100 KB). " +
        "Ungenutzte Regeln aus src/app/globals.css entfernen.",
    };
  }
  return { ok: true, message: `Ein Stylesheet:\n${list}` };
}

function main() {
  const dir = process.argv[2] ?? join(".next", "static", "chunks");
  const files = readdirSync(dir)
    .filter((name) => name.endsWith(".css"))
    .map((name) => ({ name, bytes: statSync(join(dir, name)).size }));
  const { ok, message } = evaluateCssChunks(files);
  console.log(message);
  if (!ok) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
