import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Input fields with 12.5 to 14 px make iOS Safari zoom in on focus. The rule in globals.css must (1) apply to touch, (2) set 16
// px, (3) carry `!important` and (4) stand outside any `@layer`. Tailwind 3 has no real CSS layers: `.text-sm` (0,1,0) beats a
// bare `textarea` or `select` (0,0,1). A version without `!important` had no effect live (the text field stayed at 14 px), the
// test checked only the source text.

const css = readFileSync("src/app/globals.css", "utf8").replace(/\r\n/g, "\n");
const START = css.indexOf("@media (pointer: coarse)");

/** Nesting depth of the curly braces at a position (comments contain none). */
function depthAt(text: string, index: number): number {
  let depth = 0;
  for (let i = 0; i < index; i++) {
    if (text[i] === "{") depth++;
    if (text[i] === "}") depth--;
  }
  return depth;
}

describe("Eingabefelder auf Touch-Geräten", () => {
  it("hat eine Touch-Regel", () => {
    expect(START).toBeGreaterThan(-1);
  });

  it("setzt Felder, Textfelder und Auswahllisten auf mindestens 16 px", () => {
    const block = css.slice(START, css.indexOf("\n}\n", START) + 3);
    expect(block).toMatch(/\btextarea\b/);
    expect(block).toMatch(/\bselect\b/);
    expect(block).toMatch(/\binput:not\(/);
    expect(block).toMatch(/font-size:\s*16px\s*!important/);
  });

  it("steht ausserhalb jeder @layer (sonst gewinnen die Tailwind-Grössen)", () => {
    expect(depthAt(css, START)).toBe(0);
  });
});
