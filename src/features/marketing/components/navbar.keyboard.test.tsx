import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MARKETING_NAV, Navbar } from "./navbar";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

// jsdom doesn't move the focus on Tab, so what the menu does with the key is what gets tested: which element has the focus after it.
const tab = (shiftKey = false) => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Tab", shiftKey });

function openMenu() {
  render(<Navbar />);
  const toggle = screen.getByRole("button", { name: "Open menu" });
  toggle.focus();
  fireEvent.click(toggle);
  const sheet = document.getElementById("mobile-menu")!;
  return { toggle, sheet, links: within(sheet).getAllByRole("link", { hidden: true }) };
}

describe("the mobile menu with the keyboard", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  });

  it("Escape closes it and returns the focus to its button", () => {
    const { toggle, links } = openMenu();
    links[2].focus();
    fireEvent.keyDown(links[2], { key: "Escape" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveFocus();
    expect(document.body.style.overflow).toBe("");
  });

  it("Tab visits the button and every link once and then starts again", () => {
    const { toggle, links } = openMenu();
    expect(links).toHaveLength(MARKETING_NAV.length + 2);
    for (const link of links) {
      tab();
      expect(link).toHaveFocus();
    }
    tab();
    expect(toggle).toHaveFocus();
    tab(true);
    expect(links.at(-1)).toHaveFocus();
  });

  it("brings a focus from outside into the menu", () => {
    const { toggle } = openMenu();
    toggle.blur();
    tab();
    expect(toggle).toHaveFocus();
  });

  it("leaves the keyboard alone while closed", () => {
    render(<Navbar />);
    expect(tab()).toBe(true);
    expect(fireEvent.keyDown(document.body, { key: "Escape" })).toBe(true);
    expect(document.body).toHaveFocus();
  });
});
