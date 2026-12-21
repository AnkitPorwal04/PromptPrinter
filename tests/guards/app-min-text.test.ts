import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// In the signed-in app there were 51 places with 10 to 11.5 px (hints, date lines, badges, "Finn is an AI ..."). On the phone that
// is hardly readable. Lower limit 12 px. The public pages (landing, help, comparisons, legal texts) and the auth pages are
// deliberately not covered: Kasum finds the start page good on the phone, and the hero stands on the do-not-touch list.

const APP_DIRS = [
  "src/app/(app)",
  "src/shell",
  "src/shared/ui",
  "src/features/chat",
  "src/features/projects",
  "src/features/settings",
  "src/features/prompts",
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name) ? [full] : [];
  });
}

describe("Mindestschrift in der eingeloggten App", () => {
  it("kein text-[Npx] unter 12 px", () => {
    const offenders: string[] = [];
    for (const dir of APP_DIRS) {
      for (const file of sourceFiles(dir)) {
        const text = readFileSync(file, "utf8");
        for (const m of text.matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g)) {
          if (parseFloat(m[1]) < 12) offenders.push(`${file}: ${m[0]}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
