import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Pins what makes the public pages deliverable statically.
// ─── Why a guard and not just a comment ────────────────────────────────────
// The expensive state was: `src/app/layout.tsx` read ONE line `headers()` to fetch next-themes' anti-flash nonce, and a
// `headers()` call in the root layout makes the WHOLE route tree dynamic. Result: all 38 routes were rendered per call and
// delivered with `Cache-Control: no-store`, also `/terms`, `/legal-notice` and the ten `/docs` pages. Measured live 360–510 ms
// TTFB with `X-Vercel-Cache: MISS` throughout.
// Exactly this line comes back as soon as someone needs something in the root layout that looks like a request, and the relapse is
// completely invisible: nothing breaks, the pages are just slow again. No test trips, no user complains, the bill rises quietly.
// So the property stands here as an assurance.
// `cookies()` and `draftMode()` would have the same effect and therefore stand in the list too.

const ROOT = process.cwd();

function source(...segments: string[]): string {
  return readFileSync(join(ROOT, ...segments), "utf8");
}

/** Comments out: the very explanation standing here mustn't trigger. */
function withoutComments(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}

describe("Statische oeffentliche Seiten", () => {
  const rootLayout = withoutComments(source("src", "app", "layout.tsx"));

  it.each(["headers", "cookies", "draftMode"])(
    "ruft %s() nicht im Root-Layout auf",
    (api) => {
      expect(
        new RegExp(`\\b${api}\\s*\\(`).test(rootLayout),
        `src/app/layout.tsx ruft ${api}() auf. Das macht JEDE Route dynamisch — ` +
          `auch die Rechtstexte und /docs. Was den Request braucht, gehoert in ` +
          `(app)/layout.tsx, das ohnehin dynamisch ist.`
      ).toBe(false);
    }
  );

  // The nonce must arrive where next-themes needs it. If that goes, the CSP blocks the anti-flash script and the app flickers on load.
  it("liest den Nonce im eingeloggten Layout und reicht ihn an den ThemeProvider", () => {
    const appLayout = source("src", "app", "(app)", "layout.tsx");
    expect(appLayout).toContain('headers()).get("x-nonce")');
    expect(appLayout).toContain("<ThemeProvider");
    expect(appLayout).toContain("nonce={nonce}");
  });

  // reduced-motion is accessibility, not a preference: it must also apply on the landing page, the product's most animated surface.
  it("haelt MotionShell im Root-Layout, damit reduced-motion oeffentlich gilt", () => {
    expect(rootLayout).toContain("<MotionShell>");
  });
});
