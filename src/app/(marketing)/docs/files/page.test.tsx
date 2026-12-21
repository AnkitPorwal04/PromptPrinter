import { render } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import Page from "./page";

// Every limit gets a value here that exists nowhere else: if a number stands in the article by hand or comes from the wrong
// constant, the list below no longer matches.
vi.mock("@/features/projects/lib/context-budgets", () => ({
  FILES_TOTAL_BUDGET: 41_100,
  FILES_PER_FILE_CAP: 3_100,
  FILES_TOTAL_BUDGET_WITH_BRAIN: 6_200,
  FILES_PER_FILE_CAP_WITH_BRAIN: 2_300,
  ANALYSIS_TEXT_TOTAL_BUDGET: 61_400,
  ANALYSIS_TEXT_PER_FILE_BUDGET: 12_500,
  MAX_ANALYSIS_IMAGES: 5,
}));
vi.mock("@/shared/lib/project-brain", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/project-brain")>()),
  BRAIN_PROMPT_BUDGET: 2_600,
}));

const chars = (n: number) => n.toLocaleString("en-GB");

describe("Hilfe /docs/files", () => {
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

  const text = () => render(<Page />).container.textContent!.replace(/\s+/g, " ");

  it("nennt jedes Zeichenbudget aus dem Modul, das es durchsetzt", () => {
    const article = text();
    expect(article).toContain(`Without memory: around ${chars(41_100)} characters in total, at most about ${chars(3_100)} per file.`);
    expect(article).toContain(
      `With memory: around ${chars(6_200)} characters in total, at most about ${chars(2_300)} per file. ` +
        `On top of that comes the memory block itself, at most ${chars(2_600)} characters.`
    );
    expect(article).toContain(`Together that's at most ${chars(8_800)} instead of ${chars(41_100)} characters.`);
    expect(article).toContain(
      `together up to ${chars(61_400)} characters of text, up to ${chars(12_500)} per file.`
    );
  });

  it("schreibt keine grosse Zahl von Hand", () => {
    // All numbers with thousands separators, in reading order: the separator is a comma in English.
    const numbers = text().match(/\d{1,3}(?:,\d{3})+/g) ?? [];
    expect(numbers).toEqual([41_100, 3_100, 6_200, 2_300, 2_600, 8_800, 41_100, 61_400, 12_500].map(chars));
  });

  it("nennt die Zahl der analysierten Bilder aus derselben Quelle", () => {
    const article = text();
    expect(article).toContain("PromptPrinter looks at up to five of them");
    expect(article).toContain("It's the five you uploaded first");
  });
});
