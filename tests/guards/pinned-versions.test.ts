import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Versions that Dependabot does NOT see, and the commitments around Dependabot itself.
// Dependabot knows packages from package.json and actions from .github/workflows. The Supabase CLI's version, though, stands as
// text in several places: as the action's input in e2e.yml and e2e-prod.yml, in the guide (docs/SETUP.md) and in the error message
// of e2e/support/env.ts. Whoever raises it in one place and forgets the others gets a different database locally than in the CI,
// exactly the deviation the local stack should rule out.

const ROOT = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

/** All places where the Supabase CLI version stands, with location. */
function supabaseCliVersions() {
  const found: { where: string; version: string }[] = [];

  for (const workflow of [".github/workflows/e2e.yml", ".github/workflows/e2e-prod.yml"]) {
    // `uses: supabase/setup-cli@…` followed by `with:` and `version: X`.
    const action = read(workflow).match(
      /uses:\s*supabase\/setup-cli@[^\n]*\n\s*with:\s*\n\s*version:\s*([0-9][0-9.]*)/
    );
    if (action) found.push({ where: workflow, version: action[1] });
  }

  const setup = read("docs/SETUP.md");
  for (const m of setup.matchAll(/supabase@([0-9][0-9.]*)/g)) {
    found.push({ where: "docs/SETUP.md (supabase@…)", version: m[1] });
  }
  const derzeit = setup.match(/currently\s+([0-9]+\.[0-9]+\.[0-9]+)/);
  if (derzeit) found.push({ where: 'docs/SETUP.md ("currently …")', version: derzeit[1] });

  const env = read("e2e/support/env.ts");
  for (const m of env.matchAll(/supabase@([0-9][0-9.]*)/g)) {
    found.push({ where: "e2e/support/env.ts", version: m[1] });
  }

  return found;
}

describe("Supabase-CLI-Version", () => {
  const found = supabaseCliVersions();

  it("steht an allen Stellen, an denen wir sie nennen (nichts wurde stillschweigend entfernt)", () => {
    const where = new Set(found.map((f) => f.where.split(" ")[0]));
    expect(where).toEqual(
      new Set([".github/workflows/e2e.yml", ".github/workflows/e2e-prod.yml", "docs/SETUP.md", "e2e/support/env.ts"])
    );
    // SETUP.md names it three times (running text + two commands), each of the two actions and the error message once.
    expect(found.length).toBeGreaterThanOrEqual(6);
  });

  it("ist überall dieselbe", () => {
    const versions = new Set(found.map((f) => f.version));
    expect(
      [...versions],
      "Supabase-CLI-Version weicht ab:\n" + found.map((f) => `  ${f.where}: ${f.version}`).join("\n")
    ).toHaveLength(1);
  });
});

describe("Dependabot", () => {
  const config = read(".github/dependabot.yml");

  it("deckt npm und github-actions ab, beide wöchentlich", () => {
    expect(config).toMatch(/package-ecosystem:\s*npm\b/);
    expect(config).toMatch(/package-ecosystem:\s*github-actions\b/);
    // Two entries, two schedules: none daily, none missing.
    expect(config.match(/interval:\s*weekly/g)).toHaveLength(2);
    expect(config).not.toMatch(/interval:\s*daily/);
  });

  it("gruppiert nur Minor und Patch, Majors kommen einzeln", () => {
    // Only the `groups:` blocks count (an `ignore:` names update-types too).
    const blocks = [...config.replaceAll("\r\n", "\n").matchAll(/^ {4}groups:\n((?: {6,}.*\n?)+)/gm)].map((m) => m[1]);
    expect(blocks, "je Ökosystem ein groups-Block").toHaveLength(2);
    for (const block of blocks) {
      const types = [...block.matchAll(/^\s*-\s*(\w+)\s*$/gm)].map((m) => m[1]);
      // A "major" in a group would put jumps with a breaking change into a collective PR that can't be partly reverted.
      expect(types.sort()).toEqual(["minor", "patch"]);
    }
  });

  it("begrenzt die offenen PRs", () => {
    const limits = [...config.matchAll(/open-pull-requests-limit:\s*(\d+)/g)].map((m) => Number(m[1]));
    expect(limits).toHaveLength(2);
    for (const limit of limits) {
      expect(limit).toBeGreaterThan(0);
      expect(limit).toBeLessThanOrEqual(5);
    }
  });

  it("kommt mit den Overrides zurecht: ein Override auf eine direkte Abhängigkeit folgt ihr per $name", () => {
    // If a package stands in `overrides` AND as a direct dependency, the override must be `$package`. A copy of the range breaks as
    // soon as Dependabot raises the direct entry: npm answers with EOVERRIDE ("Override for postcss@8.5.28 conflicts with direct
    // dependency"), and Dependabot can never update this dependency again.
    const pkg = JSON.parse(read("package.json")) as {
      overrides?: Record<string, unknown>;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      optionalDependencies?: Record<string, string>;
    };
    const direct = new Set([
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
      ...Object.keys(pkg.optionalDependencies ?? {}),
    ]);
    const overlapping = Object.keys(pkg.overrides ?? {}).filter((name) => direct.has(name));
    for (const name of overlapping) {
      expect(pkg.overrides![name], `overrides.${name}`).toBe(`$${name}`);
    }
  });

  it("hat keinen Auto-Merge: kein Workflow dafür, jeder Merge ist Kasums Entscheidung", () => {
    const dir = join(ROOT, ".github", "workflows");
    for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))) {
      const text = readFileSync(join(dir, file), "utf8");
      // Comments may name the word (this file explains it itself), the executable part may not.
      const code = text
        .split("\n")
        .filter((line) => !line.trimStart().startsWith("#"))
        .join("\n");
      expect(code, `${file}: Auto-Merge verdrahtet`).not.toMatch(
        /--auto\b|enable-auto-merge|dependabot\/fetch-metadata|gh pr merge/
      );
    }
  });
});
