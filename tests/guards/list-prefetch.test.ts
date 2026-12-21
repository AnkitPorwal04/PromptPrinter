import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Rows of long lists (chats, projects) don't prefetch by themselves (#157).
 * A `<Link>` in the viewport triggers a prefetch in production, for dynamic routes a request through proxy and Supabase auth. With
 * a hundred chats in list and sidebar that is a hundred calls per page view for chats that are almost never opened. These files
 * render rows of such lists and therefore use `HoverPrefetchLink` (prefetches only on hover, focus or touch).
 * The lists of sidebar and mobile navigation stand in `nav-lists.tsx`. This file renders only rows and may therefore not know
 * `next/link` at all: so a row whose `href` comes from a variable or prop stands out too. Sidebar and mobile navigation must both
 * take the lists from there, otherwise a view could write rows of its own again. They also have other links (logo, "New chat"),
 * for which the ban on bare rows additionally holds.
 */
const NAV_ROWS = "src/shell/components/nav-lists.tsx";

const LIST_FILES = [
  NAV_ROWS,
  "src/features/chat/components/chat-list.tsx",
  "src/features/prompts/components/library-card.tsx",
];

const NAV_VIEWS = ["src/shell/components/sidebar.tsx", "src/shell/components/mobile-nav.tsx"];

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

// A bare `<Link` (not `<LinkX`) whose attributes up to the href run to a chat or project row. `[^<]` keeps the search inside the tag: a later `<` ends it.
const BARE_ROW_LINK =
  /<Link\b[^<]*?href=\{`(?:\/chats\/|\/projects\/|\$\{basePath\}\/)\$\{[^}]+\}`\}/;

describe("Listenzeilen prefetchen erst bei Hover", () => {
  it.each(LIST_FILES)("%s: Zeilen von Chat- und Projektlisten sind HoverPrefetchLink", (file) => {
    const source = read(file);
    expect(source).toContain("<HoverPrefetchLink");
    expect(source).not.toMatch(BARE_ROW_LINK);
  });

  it(`${NAV_ROWS} kennt next/link nicht, keine Zeile ist ein bloßes <Link oder <a`, () => {
    const source = read(NAV_ROWS);
    expect(source).not.toMatch(/["']next\/link["']/);
    expect(source).not.toMatch(/<(?:Link|a)\b/);
  });

  it.each(NAV_VIEWS)("%s: nimmt beide Listen aus nav-lists, keine eigene Zeile als bloßes <Link", (file) => {
    const source = read(file);
    expect(source).toContain("<ChatNavList");
    expect(source).toContain("<ProjectNavList");
    expect(source).not.toMatch(BARE_ROW_LINK);
  });

  it("die Hülle schaltet `prefetch` aus und bei Ansteuern wieder auf Standard", () => {
    const source = read("src/shared/ui/hover-prefetch-link.tsx");
    expect(source).toMatch(/prefetch=\{armed \? null : false\}/);
    for (const handler of ["onMouseEnter", "onFocus", "onTouchStart"]) {
      expect(source).toContain(handler);
    }
  });
});
