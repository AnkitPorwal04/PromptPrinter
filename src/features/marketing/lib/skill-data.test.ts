import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PUBLIC_PREFIXES } from "@/shared/lib/app-routes";
import { SKILL_VERSION, SKILL_ZIP_FILENAME, SKILL_ZIP_SHA256, SKILL_ZIP_URL } from "./skill-data";

// The download on /skill leads to code that visitors run on their machine (#240). The checksum next to the button applies only to
// exactly this file; version, file and checksum therefore change only together.

describe("Skill-Download", () => {
  it("liegt auf dieser Seite, mit der Version im Dateinamen", () => {
    expect(SKILL_ZIP_FILENAME).toBe(`promptprinter-pp-${SKILL_VERSION}.zip`);
    expect(SKILL_ZIP_URL).toBe(`/skill/${SKILL_ZIP_FILENAME}`);
  });

  // The proxy also runs for .zip (its matcher excludes only images): a path outside the public prefixes would send visitors without an
  // account to /login instead of to the file.
  it("liegt unter einem öffentlichen Pfad, braucht also keine Anmeldung", () => {
    expect(PUBLIC_PREFIXES.some((prefix) => SKILL_ZIP_URL.startsWith(`${prefix}/`))).toBe(true);
  });

  it("die Datei in public/ hat genau die Prüfsumme, die auf der Seite steht", () => {
    const bytes = readFileSync(join(process.cwd(), "public", SKILL_ZIP_URL));
    expect(SKILL_ZIP_SHA256).toMatch(/^[0-9a-f]{64}$/);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(SKILL_ZIP_SHA256);
  });

  // Pins the pair so a single value doesn't wander. Whoever raises the version puts the new file in public/skill/ and changes version
  // and checksum in skill-data.ts AND here.
  it("ändert Version und Prüfsumme nur zusammen", () => {
    expect({ version: SKILL_VERSION, sha256: SKILL_ZIP_SHA256 }).toEqual({
      version: "0.4.1",
      sha256: "25ee9101377a220e4548ae7ef97cf5cd8ad8280ba7c65608e66d92b4dbc01b52",
    });
  });
});
