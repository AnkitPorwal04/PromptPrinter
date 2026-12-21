import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { requiresSession } from "@/server/supabase/middleware";
import { APP_PREFIXES, isAppPath } from "@/shared/lib/app-routes";

// Pins the proxy's route lists against the real route tree.
// ─── Why a guard ───────────────────────────────────────────────────────────
// The proxy knows three kinds of paths: public (PUBLIC_*) and signed-in app (APP_PREFIXES), both in shared/lib/app-routes.ts, and
// everything else, which gets a 404 when signed out.
// Both lists are maintained by hand and have deviated from the route tree before (/prompts was missing). A forgotten entry is
// inconspicuous in both directions:
//   - new app page without an entry: signed out a 404 instead of login, and only the (app) layout guards it, one layer later than intended
//   - new public page without an entry: signed in you see it, every visitor and every search engine gets a 404
// The test therefore reads the folders and demands the matching list for each.

const APP_DIR = join(process.cwd(), "src", "app");

/** The URL segments directly under a folder, without route groups "(…)". */
function routeSegments(...segments: string[]): string[] {
  return readdirSync(join(APP_DIR, ...segments), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("("))
    .map((entry) => `/${entry.name}`);
}

describe("Routenlisten des Proxys", () => {
  it("führt jeden Ordner unter (app) als App-Pfad", () => {
    const appRoutes = routeSegments("(app)");
    expect(appRoutes.length).toBeGreaterThan(0);

    const missing = appRoutes.filter((route) => !isAppPath(route));
    expect(
      missing,
      `Diese Ordner unter src/app/(app) fehlen in APP_PREFIXES ` +
        `(src/shared/lib/app-routes.ts): ${missing.join(", ")}`
    ).toEqual([]);
  });

  it("lässt jede öffentliche Seite ohne Sitzung durch", () => {
    const publicRoutes = [
      ...routeSegments("(marketing)"),
      ...routeSegments("(marketing)", "(legal)"),
      ...routeSegments("(auth)"),
    ];
    expect(publicRoutes.length).toBeGreaterThan(0);

    const blocked = publicRoutes.filter((route) => requiresSession(route));
    expect(
      blocked,
      `Diese öffentlichen Seiten fehlen in PUBLIC_PREFIXES ` +
        `(src/shared/lib/app-routes.ts) und antworten abgemeldet mit 404: ` +
        blocked.join(", ")
    ).toEqual([]);
  });

  it("zählt keinen App-Pfad zu den öffentlichen", () => {
    expect(APP_PREFIXES.filter((prefix) => !requiresSession(prefix))).toEqual([]);
  });

  // #143: CLAUDE.md sends new pages to "APP_PREFIXES" and "PUBLIC_PREFIXES (file)". If the path stood wrongly there, the next session would look for the list in a place where it never was.
  it("CLAUDE.md nennt die Datei, in der APP_PREFIXES und PUBLIC_PREFIXES wirklich stehen", () => {
    const claude = readFileSync(join(process.cwd(), "CLAUDE.md"), "utf8");
    const row = claude.split("\n").find((line) => line.includes("PUBLIC_PREFIXES"));
    expect(row, "CLAUDE.md nennt PUBLIC_PREFIXES nicht mehr").toBeDefined();

    const file = /`([\w/.-]*app-routes\.ts)`/.exec(row ?? "")?.[1];
    expect(file, `Die Zeile nennt keine Datei app-routes.ts: ${row}`).toBeDefined();

    const source = readFileSync(join(process.cwd(), "src", file ?? ""), "utf8");
    for (const name of ["APP_PREFIXES", "PUBLIC_PREFIXES"]) {
      expect(source, `src/${file} exportiert ${name} nicht`).toMatch(
        new RegExp(`export const ${name}\\b`)
      );
    }
  });
});

// ─── Unknown addresses under an app prefix (#149) ──────────────────────────
// The app paths get the nonce policy in src/proxy.ts. If an address like /settings/x matches no route, it goes to the static root
// 404, whose inline scripts carry no nonce: the policy blocks them, the page never hydrates, signed in an empty page stands there.
// A catch-all route per prefix sends such addresses through notFound() into the 404 of the app layout. For prefixes with a [id] segment of their own (chats, projects) it sits below it, otherwise directly in the prefix.
describe("Auffangrouten der App", () => {
  const catchAll = (segment: string) =>
    ["[...rest]", join("[id]", "[...rest]")]
      .map((dir) => join(APP_DIR, "(app)", segment.slice(1), dir, "page.tsx"))
      .find((file) => existsSync(file));

  it("hat für jeden Ordner unter (app) eine Auffangroute, die notFound() ruft", () => {
    const missing: string[] = [];
    for (const route of routeSegments("(app)")) {
      const file = catchAll(route);
      if (!file || !/notFound\(\)/.test(readFileSync(file, "utf8"))) missing.push(route);
    }
    expect(
      missing,
      `Diese Präfixe haben keine Auffangroute "[...rest]/page.tsx" mit notFound(); eingeloggt zeigt eine ` +
        `unbekannte Unterseite sonst eine leere Seite: ${missing.join(", ")}`
    ).toEqual([]);
  });
});
