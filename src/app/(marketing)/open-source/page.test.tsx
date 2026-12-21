import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { LICENSE_URL, REPO_URL, SELF_HOSTING_DOC_PATH } from "@/features/marketing/lib/open-source";
import OpenSourcePage from "./page";

// The page says what PromptPrinter costs: nothing. The test reads what STANDS on it, because a price, a plan or a dead link would
// otherwise only be noticed when reading in the browser.

describe("Seite /open-source", () => {
  // FadeIn waits with whileInView for an IntersectionObserver that jsdom doesn't know.
  beforeAll(() => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return [];
        }
      }
    );
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("hat genau eine Hauptüberschrift und nennt keinen Preis und keinen Plan Pro", () => {
    const { container } = render(<OpenSourcePage />);

    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(container.textContent).toContain("free and open source");
    expect(container.textContent).toContain("three prompts");
    expect(container.textContent).not.toMatch(/€|\bPro\b|Abo|subscription/);
  });

  it("zeigt den ersten Abschnitt ohne Einblenden per JavaScript, er ist mobil das grösste Element", () => {
    render(<OpenSourcePage />);
    const section = screen.getByRole("region", { name: "In the browser, right here" });
    expect(section.closest(".enter-rise")).not.toBeNull();
    for (let el: HTMLElement | null = section; el; el = el.parentElement) {
      expect(el.style.opacity, "ein Vorfahr liefert opacity 0 aus").not.toBe("0");
    }
  });

  it("zeigt die drei Wege und die Lizenz, je mit ihrem Link", () => {
    render(<OpenSourcePage />);
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));

    expect(hrefs).toEqual(
      expect.arrayContaining(["/signup", "/terminal", SELF_HOSTING_DOC_PATH, LICENSE_URL, REPO_URL])
    );
    expect(screen.getByText(/--local/)).toBeInTheDocument();
    expect(screen.getByText(/The name PromptPrinter, the logo/)).toBeInTheDocument();
  });

  it("öffnet die Adressen auf GitHub in einem neuen Tab", () => {
    render(<OpenSourcePage />);
    for (const link of screen.getAllByRole("link")) {
      if (!link.getAttribute("href")?.startsWith("https://github.com/")) continue;
      expect(link).toHaveAttribute("target", "_blank");
      expect(link.getAttribute("rel")).toContain("noopener");
    }
  });
});
