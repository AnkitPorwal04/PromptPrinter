import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { thirdPartiesFor, type ThirdParties } from "@/server/security/csp";

// Ties the path lists in src/server/security/csp.ts (thirdPartiesFor) to the source text they describe.
// ─── Why this guard exists ──────────────────────────────────────────────────
// The CSP allows Cloudflare Turnstile only to the routes that embed it. That is a hand-maintained list, and it fails in the quietest
// way: if someone embeds the captcha on another page and forgets the list, the script doesn't load there, and the browser reports it
// only in the console. The form would be dead without a test or the build noticing. So this guard follows the imports from every
// page.tsx and checks that the list names exactly the pages that actually reach the module.
// Both directions: a page that reaches a module and is missing from the list (broken), and a path in the list that no page reaches
// any more (dead entry that allows a third party for no reason).

const SRC = join(process.cwd(), "src");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

const FILES = sourceFiles(SRC);

function resolveImport(from: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = join(SRC, specifier.slice(2));
  else if (specifier.startsWith(".")) base = resolve(dirname(from), specifier);
  else return null; // package, no code of our own
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, "index.ts"),
    join(base, "index.tsx"),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

const IMPORT_RE = /(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g;

const GRAPH = new Map<string, string[]>(
  FILES.map((file) => {
    const text = readFileSync(file, "utf8");
    const deps = [...text.matchAll(IMPORT_RE)]
      .map((m) => resolveImport(file, m[1]))
      .filter((d): d is string => d !== null);
    return [file, deps];
  })
);

function reaches(entry: string, targets: Set<string>): boolean {
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length > 0) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (targets.has(file)) return true;
    stack.push(...(GRAPH.get(file) ?? []));
  }
  return false;
}

/** `src/app/(marketing)/(legal)/terms/page.tsx` -> `/terms` (Routengruppen fallen weg). */
function routeOf(file: string): string {
  const rel = relative(join(SRC, "app"), dirname(file)).replace(/\\/g, "/");
  const segments = rel.split("/").filter((s) => s && !/^\(.*\)$/.test(s));
  return `/${segments.join("/")}`;
}

function entriesReaching(modules: string[]): { pages: string[]; layouts: string[] } {
  const targets = new Set(modules.map((m) => join(SRC, m)));
  for (const t of targets) expect(existsSync(t), `${t} fehlt, Guard veraltet`).toBe(true);
  const hit = (name: string) =>
    FILES.filter((f) => f.startsWith(join(SRC, "app")) && f.endsWith(name) && reaches(f, targets));
  return { pages: hit("page.tsx").map(routeOf), layouts: hit("layout.tsx").map(routeOf) };
}

const CASES: { party: keyof ThirdParties; label: string; modules: string[] }[] = [
  {
    party: "turnstile",
    label: "Cloudflare Turnstile",
    modules: ["shared/ui/turnstile-widget.tsx"],
  },
];

describe.each(CASES)("CSP-Freigabe: $label", ({ party, modules }) => {
  const { pages, layouts } = entriesReaching(modules);

  it("wird von mindestens einer Seite eingebunden (sonst ist der Guard blind)", () => {
    expect(pages.length).toBeGreaterThan(0);
  });

  it("wird von keinem Layout eingebunden, denn das gälte für alle Seiten darunter", () => {
    expect(layouts, `Layout bindet ${party} ein, die Freigabe pro Pfad greift dafür nicht`).toEqual([]);
  });

  it("ist für jede Seite freigegeben, die es einbindet", () => {
    const missing = pages.filter((route) => !thirdPartiesFor(route)[party]);
    expect(
      missing,
      `Diese Seiten binden ${party} ein, thirdPartiesFor() gibt es dort aber nicht frei. ` +
        `Das Skript würde im Browser an der CSP scheitern:\n  ${missing.join("\n  ")}`
    ).toEqual([]);
  });

  it("gibt keine Seite frei, die es nicht mehr einbindet", () => {
    // The paths for which thirdPartiesFor() allows are determined by the list in csp.ts alone: the question is asked with the routes of all pages of the app.
    const allRoutes = FILES.filter((f) => f.startsWith(join(SRC, "app")) && f.endsWith("page.tsx")).map(routeOf);
    const granted = allRoutes.filter((route) => thirdPartiesFor(route)[party]);
    const stale = granted.filter((route) => !pages.includes(route));
    expect(
      stale,
      `Freigegeben, aber von der Seite nicht eingebunden (Eintrag in csp.ts entfernen):\n  ${stale.join("\n  ")}`
    ).toEqual([]);
  });
});
