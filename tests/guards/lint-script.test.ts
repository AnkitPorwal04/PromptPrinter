import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// #138: `next lint` is deprecated and goes away with Next 16, a gate step that then disappears breaks the CI. So `npm run lint`
// calls the ESLint CLI, and with `--max-warnings 0`, so a new warning stops the gate instead of vanishing among old ones. Both
// break silently: someone reverts the call, or removes the limit, and nobody sees it until the next warning slips through.

const scripts = (JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> }).scripts;
const config = readFileSync("eslint.config.mjs", "utf8");

describe("Lint-Aufruf", () => {
  it("ruft die ESLint-CLI auf, nicht next lint", () => {
    expect(scripts.lint).toMatch(/^eslint\b/);
    expect(scripts.lint).not.toMatch(/next lint/);
  });

  it("lässt keine Warnung durch", () => {
    expect(scripts.lint).toMatch(/--max-warnings 0\b/);
  });

  it("ignoriert Build-Ausgaben und erzeugte Dateien (sonst über 40 000 Meldungen und fünf Minuten)", () => {
    for (const ignored of [".next/**", "test-results/**", "next-env.d.ts"]) {
      expect(config).toContain(`"${ignored}"`);
    }
  });

  it("lässt Parameter mit Unterstrich vorn unbenutzt", () => {
    expect(config).toMatch(/argsIgnorePattern:\s*"\^_"/);
  });
});
