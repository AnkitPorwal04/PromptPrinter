import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Pins that the heading of a public page is visible without JavaScript.
// ─── Why a guard ───────────────────────────────────────────────────────────
// framer-motion delivers a `style="opacity:0"` in the HTML for `initial={{ opacity: 0 }}` (directly or through `FadeIn`). The h1
// of every public page thus stood invisible in the first frame and appeared only after hydration. Lighthouse measured LCP 3.0 to
// 3.4 s on mobile at FCP 1.0 s for that, about 1.7 s of it pure "element render delay".
// The error looks like a pretty fade-in on a fast machine. Nobody notices if it comes back.

const ROOTS = [
  join(process.cwd(), "src", "app", "(marketing)"),
  join(process.cwd(), "src", "features", "marketing", "components"),
];

function tsxFilesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return tsxFilesIn(full);
    return /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name) ? [full] : [];
  });
}

const files = ROOTS.flatMap(tsxFilesIn).map((file) => ({
  name: relative(process.cwd(), file).replace(/\\/g, "/"),
  source: readFileSync(file, "utf8"),
}));

describe("Sichtbare Überschriften", () => {
  it("findet die öffentlichen Seiten und ihre Komponenten", () => {
    expect(files.length).toBeGreaterThan(25);
  });

  it("animiert keine h1 über framer-motion", () => {
    // `m.h1` is the short form under LazyMotion (lazy-motion.test.ts), `motion.h1` the long one.
    const offenders = files.filter((f) => /<(?:m|motion)\.h1\b/.test(f.source)).map((f) => f.name);
    expect(
      offenders,
      `m.h1 liefert opacity:0 im HTML aus. Nimm die Klasse "enter-rise":\n${offenders.join("\n")}`
    ).toEqual([]);
  });

  it("stellt keine h1 in ein FadeIn", () => {
    // From the opening <FadeIn …> to the first h1, without a </FadeIn> closing in between.
    const wrapped = /<FadeIn\b[^>]*>(?:(?!<\/FadeIn>)[\s\S])*?<h1\b/;
    const offenders = files.filter((f) => wrapped.test(f.source)).map((f) => f.name);
    expect(
      offenders,
      `FadeIn blendet erst nach dem Hydrieren ein. Für den Seitenkopf gibt es <Rise>:\n${offenders.join("\n")}`
    ).toEqual([]);
  });
});
