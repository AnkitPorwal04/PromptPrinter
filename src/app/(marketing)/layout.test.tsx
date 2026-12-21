import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import MarketingLayout from "./layout";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

// #144: navbar (<header>) and footer (<footer>) lie NEXT TO <main>. Inside <main> they lose their role as landmarks (banner,
// contentinfo), and a screen reader's landmark navigation would have only one main region that includes both. axe doesn't report
// that (it checks only existing landmarks), so this test pins it.
describe("MarketingLayout: Landmarken", () => {
  // jsdom doesn't know matchMedia, the navbar closes its menu above 768 px.
  beforeEach(() => {
    vi.stubGlobal(
      "matchMedia",
      (query: string) =>
        ({
          matches: false,
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList
    );
  });

  function renderLayout() {
    return render(
      <MarketingLayout>
        <section data-testid="page">Inhalt der Seite</section>
      </MarketingLayout>
    );
  }

  it("hat genau ein <main>, und die Seite liegt darin", () => {
    const { container } = renderLayout();
    const mains = container.querySelectorAll("main");
    expect(mains).toHaveLength(1);
    expect(mains[0].contains(screen.getByTestId("page"))).toBe(true);
  });

  it("legt die Navbar (<header>) nicht in <main>", () => {
    const { container } = renderLayout();
    const header = container.querySelector("header");
    expect(header, "Die Navbar ist kein <header> mehr").not.toBeNull();
    expect(container.querySelector("main")?.contains(header)).toBe(false);
  });

  it("legt den Footer (<footer>) nicht in <main>", () => {
    const { container } = renderLayout();
    const footer = container.querySelector("footer");
    expect(footer, "Der Footer ist kein <footer> mehr").not.toBeNull();
    expect(container.querySelector("main")?.contains(footer)).toBe(false);
  });

  it("hält die Reihenfolge Kopf, Hauptbereich, Fuß", () => {
    const { container } = renderLayout();
    const header = container.querySelector("header");
    const main = container.querySelector("main");
    const footer = container.querySelector("footer");
    expect(header?.compareDocumentPosition(main as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(main?.compareDocumentPosition(footer as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  // The skip link stands in the navbar and points to #main-content, which every page sets itself: it must stay and point to the same anchor.
  it("behält den Skip-Link zum Inhalt", () => {
    renderLayout();
    expect(screen.getByRole("link", { name: "Skip to content" })).toHaveAttribute(
      "href",
      "#main-content"
    );
  });
});
