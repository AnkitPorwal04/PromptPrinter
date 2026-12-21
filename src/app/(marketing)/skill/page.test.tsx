import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import SkillPage from "./page";
import {
  SKILL_SOURCE_URL,
  SKILL_ZIP_FILENAME,
  SKILL_ZIP_SHA256,
  SKILL_ZIP_URL,
} from "@/features/marketing/lib/skill-data";

// The download stands directly under the heading, in a light blue box, the explanation after it. The test reads what STANDS on the
// page, not only what stands in the data.

describe("Seite /skill", () => {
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

  it("hat genau eine Hauptüberschrift", () => {
    render(<SkillPage />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("verlinkt das ZIP auf dieser Seite und das Repository auf GitHub, das ZIP ohne neuen Tab", () => {
    render(<SkillPage />);
    const zip = screen.getByRole("link", { name: /Download ZIP/ });
    expect(zip).toHaveAttribute("href", SKILL_ZIP_URL);
    // A fixed file of this page (#240): what the page shows can't shift under the visitors.
    expect(SKILL_ZIP_URL).toBe(`/skill/${SKILL_ZIP_FILENAME}`);
    expect(zip).toHaveAttribute("download", SKILL_ZIP_FILENAME);
    expect(zip).not.toHaveAttribute("target");
    const repo = screen.getByRole("link", { name: /View on GitHub/ });
    expect(repo).toHaveAttribute("href", SKILL_SOURCE_URL);
    expect(repo).toHaveAttribute("target", "_blank");
    expect(repo.getAttribute("rel")).toContain("noopener");
  });

  it("zeigt die SHA-256 der Datei, die der Knopf lädt, im Kasten und sagt, wie man sie vergleicht", () => {
    render(<SkillPage />);
    const box = screen.getByRole("region", { name: "How to get it" });
    expect(within(box).getByTestId("skill-sha256")).toHaveTextContent(SKILL_ZIP_SHA256);
    // The commands name the file name under which the button saves, not an invented one.
    expect(box.textContent).toContain(`shasum -a 256 ${SKILL_ZIP_FILENAME}`);
    expect(box.textContent).toContain(`Get-FileHash ${SKILL_ZIP_FILENAME}`);
  });

  it("nennt den Installationsbefehl und den Aufruf", () => {
    const { container } = render(<SkillPage />);
    const code = [...container.querySelectorAll("pre")].map((pre) => pre.textContent);
    expect(code).toContain("node install.mjs");
    expect(code.some((c) => c?.startsWith("/pp "))).toBe(true);
  });

  it("zeigt den Download direkt unter der Überschrift in einem hellblauen Kasten, vor der Erklärung", () => {
    const { container } = render(<SkillPage />);
    const box = screen.getByRole("region", { name: "How to get it" });
    expect(box.className).toContain("bg-accent");
    expect(within(box).getByRole("link", { name: /Download ZIP/ })).toHaveAttribute("href", SKILL_ZIP_URL);
    expect(within(box).getByRole("link", { name: /View on GitHub/ })).toHaveAttribute("href", SKILL_SOURCE_URL);
    // The three steps stand in the box, not only below it.
    expect(within(box).getAllByRole("listitem").map((li) => li.querySelector("h3")?.textContent)).toEqual([
      "Download",
      "Install",
      "Use it",
    ]);

    const text = container.textContent ?? "";
    expect(text.indexOf("How to get it")).toBeLessThan(text.indexOf("It reads what's there"));
    expect(text.indexOf("View on GitHub")).toBeLessThan(text.indexOf("It reads what's there"));
    // The explanation (the three cards) comes after the box.
    expect(within(box).queryByText("It reads what's there")).toBeNull();
    expect(text).toContain("It writes a work order");
    expect(text).toContain("It waits for your yes");
  });

  it("sagt nichts über ein Experiment und nennt keine Messzahlen", () => {
    const { container } = render(<SkillPage />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/Ehrlich vorab|Experiment|verfehlt|Messlatte|Plan-Modus|nicht blind|honest up front|missed|benchmark|plan mode/i);
    expect(text).not.toMatch(/\d+ (von|of|out of) \d+ (Fakten|Punkten|Aufgaben|facts|points|tasks)/);
  });

  it("nennt keine Bau-Tools und keinen Preis", () => {
    const { container } = render(<SkillPage />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/Lovable|Cursor|\bv0\b|Vibe/i);
    expect(text).not.toMatch(/€|\bEUR\b|\bCHF\b|\bUSD\b/);
  });
});
