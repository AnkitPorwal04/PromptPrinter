import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// CLAUDE.md is loaded at the start of every session and counts as the state of the art. What can be recounted from the repo must
// not go stale there. Whether a migration is in production this test doesn't see, that needs the database.
const root = process.cwd();

describe("CLAUDE.md, IST-Zustand", () => {
  const text = readFileSync(join(root, "CLAUDE.md"), "utf8");

  it("nennt die höchste Migration, die im Repo liegt", () => {
    const numbers = readdirSync(join(root, "supabase/migrations"))
      .map((f) => f.match(/^(\d{4})_/)?.[1])
      .filter((n): n is string => Boolean(n))
      .sort();
    const highest = numbers[numbers.length - 1];
    expect(text).toContain(`Migrationen 0001 bis ${highest} in`);
  });

  it("zählt keine Testdateien im Text", () => {
    expect(text).not.toMatch(/\d+ Testdateien/);
  });
});
