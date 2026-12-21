import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// On the phone the plans page was scrollable sideways at 375 px. The table sits in an `overflow-x-auto` div, but its `sr-only`
// labels are `position: absolute`. Without a positioned ancestor they belong to the document and not to the scrolling div: the div
// doesn't clip them, the page becomes wider than the phone. A `relative` on the div suffices.

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name) ? [full] : [];
  });
}

describe("scrollende Tabellenrahmen", () => {
  it("sind positioniert, wenn die Datei sr-only-Text in einer Tabelle hat", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles("src")) {
      const text = readFileSync(file, "utf8");
      if (!text.includes("<table") || !text.includes("sr-only")) continue;
      for (const m of text.matchAll(/className="([^"]*\boverflow-x-auto\b[^"]*)"/g)) {
        if (!/\b(relative|absolute|fixed|sticky)\b/.test(m[1])) offenders.push(`${file}: ${m[1]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
