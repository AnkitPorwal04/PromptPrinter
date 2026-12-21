import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// One Node major version for everything we test and ship.
// Production ran on Node 24 (Vercel) while CI, E2E, Docker and .nvmrc stood on 22: what was tested was never what was shipped.
// This test reads all places where the version stands and fails if they drift apart. The source of truth is `.nvmrc`.
// WHAT THIS TEST CAN'T SEE: the project setting "Node.js Version" in Vercel lies outside the repository. Since `engines.node` in
// package.json overrides the project setting (Vercel documentation, "Node.js versions"), the engines line really decides, and
// this test checks it. Whoever switches the major version additionally sets the Vercel setting to the same version (docs/SETUP.md, "Node version").

const ROOT = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n");

const nvmrc = read(".nvmrc").trim();
const major = Number(nvmrc);
const pkg = JSON.parse(read("package.json")) as {
  engines?: { node?: string };
  devDependencies?: Record<string, string>;
};

const workflowFiles = readdirSync(join(ROOT, ".github", "workflows")).filter((f) => /\.ya?ml$/.test(f));

// Exception for the programs that run at the user's (cli/, skill/): their engines.node names a lower bound (">=22"), their
// workflow tests a matrix. It contains the lower bound and the version from .nvmrc and nothing outside; every other workflow has no matrix for Node.
const PACKAGE_OF_WORKFLOW: Record<string, string> = { "cli.yml": "cli/package.json", "skill.yml": "skill/package.json" };

function nodeMatrixFits(file: string, text: string): boolean {
  const packageFile = PACKAGE_OF_WORKFLOW[file];
  if (!packageFile) return false;
  const engines = (JSON.parse(read(packageFile)) as { engines?: { node?: string } }).engines?.node ?? "";
  const floor = Number(engines.match(/^>=\s*(\d+)$/)?.[1]);
  const versions = text
    .match(/^\s*node:\s*\[([^\]]*)\]/m)?.[1]
    .split(",")
    .map((entry) => Number(entry.trim().replace(/^["']|["']$/g, "")));
  if (!floor || !versions) return false;
  return versions.includes(floor) && versions.includes(major) && versions.every((v) => v >= floor && v <= major);
}

describe(".nvmrc", () => {
  it("nennt genau eine ganze Hauptversion", () => {
    expect(nvmrc).toMatch(/^\d+$/);
    expect(major).toBeGreaterThanOrEqual(20);
  });
});

describe(`Node ${major} an allen Stellen`, () => {
  it("package.json: engines.node ist genau diese Hauptversion (Vercel liest es und es übersteuert die Projekt-Einstellung)", () => {
    expect(pkg.engines?.node).toBe(`${major}.x`);
  });

  it("Dockerfile: jede Stufe baut auf node:<Hauptversion>-alpine, per Digest festgelegt und überall derselbe", () => {
    const froms = [...read("Dockerfile").matchAll(/^FROM\s+(node:\S+)/gm)].map((m) => m[1]);
    // deps, builder, runner. Fewer would mean a stage was removed and this test silently checks less.
    expect(froms.length).toBeGreaterThanOrEqual(3);
    for (const image of froms) expect(image).toMatch(new RegExp(`^node:${major}-alpine@sha256:[0-9a-f]{64}$`));
    expect(new Set(froms).size).toBe(1);
  });

  it("jeder setup-node-Schritt der Workflows nimmt die Version aus .nvmrc (oder nennt dieselbe)", () => {
    let steps = 0;
    for (const file of workflowFiles) {
      const text = read(join(".github", "workflows", file));
      for (const m of text.matchAll(/uses:\s*actions\/setup-node@[^\n]*\n\s*with:\n((?:\s{10,}.*\n?)+)/g)) {
        steps++;
        const withBlock = m[1];
        const fromFile = /^\s*node-version-file:\s*\.nvmrc\s*$/m.test(withBlock);
        const literal = withBlock.match(/^\s*node-version:\s*["']?(\d+)/m);
        const matrix = /^\s*node-version:\s*\$\{\{\s*matrix\.node\s*\}\}\s*$/m.test(withBlock) && nodeMatrixFits(file, text);
        expect(
          fromFile || (literal !== null && Number(literal[1]) === major) || matrix,
          `${file}: setup-node ohne node-version-file: .nvmrc, ohne Version ${major} und ohne passende Matrix`
        ).toBe(true);
      }
    }
    // ci.yml, e2e.yml, audit.yml.
    expect(steps).toBeGreaterThanOrEqual(3);
  });

  it("Workflows und Doku nennen kein anderes Basis-Image mehr", () => {
    for (const file of workflowFiles) {
      const text = read(join(".github", "workflows", file));
      for (const m of text.matchAll(/node:(\d+)-alpine/g)) {
        expect(Number(m[1]), `${file}: node:${m[1]}-alpine`).toBe(major);
      }
    }
    const docker = read("docs/DOCKER.md");
    expect(docker).toContain(`node:${major}-alpine`);
    for (const m of docker.matchAll(/node:(\d+)-alpine/g)) expect(Number(m[1]), "docs/DOCKER.md").toBe(major);
  });

  it("@types/node hat dieselbe Hauptversion (Typen für ein neueres Node ließen APIs zu, die in Produktion fehlen)", () => {
    const range = pkg.devDependencies?.["@types/node"] ?? "";
    expect(range, "@types/node fehlt in devDependencies").not.toBe("");
    expect(Number(range.replace(/^[^\d]*/, "").split(".")[0])).toBe(major);
  });

  it("Dependabot schlägt keinen @types/node-Major vor (den setzt, wer die Node-Version wechselt)", () => {
    const config = read(".github/dependabot.yml");
    expect(config).toMatch(
      /dependency-name:\s*["']@types\/node["']\s*\n\s*update-types:\s*\n\s*-\s*["']version-update:semver-major["']/
    );
  });

  it(".devcontainer/devcontainer.json nennt dieselbe Hauptversion (Codespaces soll testen, was ausgeliefert wird)", () => {
    const devcontainer = read(".devcontainer/devcontainer.json");
    const image = devcontainer.match(/javascript-node:(\d+)/);
    expect(image, ".devcontainer/devcontainer.json ohne javascript-node:<Hauptversion>").not.toBeNull();
    expect(Number(image?.[1])).toBe(major);
  });

  it("docs/SETUP.md beschreibt die Version unter 'Node version'", () => {
    const setup = read("docs/SETUP.md");
    const section = setup.split(/^### Node version\s*$/m)[1]?.split(/^#{2,3} /m)[0] ?? "";
    expect(section, "Abschnitt '### Node version' fehlt").not.toBe("");
    // The bold-set commitment, not any mention: the section names Node 22, 20 and 26 too for context.
    expect(section).toContain(`**Node ${major}**`);
    // The note about the setting outside the repository is the reason the section exists.
    expect(section).toMatch(/Vercel/);
  });

  // In the CI setup-node sets the version from .nvmrc. If the runtime here doesn't match, the setup-node step has become
  // ineffective, and all the CI's tests would again run on the wrong version. Locally deliberately not enforced: whoever develops with another version shouldn't fail on this test.
  it.runIf(process.env.CI === "true")("die CI läuft tatsächlich auf der Version aus .nvmrc", () => {
    expect(Number(process.versions.node.split(".")[0])).toBe(major);
  });
});
