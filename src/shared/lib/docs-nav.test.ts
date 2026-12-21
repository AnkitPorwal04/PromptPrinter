import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { latestCalendarDate } from "@tests/support/article-date";
import { DOCS_GROUPS, DOCS_ORDER, DOCS_PUBLISHED, docBySlug, docNeighbours, docStep } from "./docs-nav";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

describe("docs-nav", () => {
  it("vergibt jeden Slug nur einmal", () => {
    const slugs = DOCS_ORDER.map((article) => article.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("zählt die Schritte ab 1 in Lesereihenfolge", () => {
    expect(docStep(DOCS_ORDER[0].slug)).toBe(1);
    expect(docStep(DOCS_ORDER[DOCS_ORDER.length - 1].slug)).toBe(DOCS_ORDER.length);
  });

  it("kennt an den Enden nur einen Nachbarn", () => {
    expect(docNeighbours(DOCS_ORDER[0].slug).prev).toBeNull();
    expect(docNeighbours(DOCS_ORDER[DOCS_ORDER.length - 1].slug).next).toBeNull();
    expect(docNeighbours("gibt-es-nicht")).toEqual({ prev: null, next: null });
  });

  it("findet einen Artikel über seinen Slug", () => {
    expect(docBySlug(DOCS_ORDER[0].slug)).toBe(DOCS_ORDER[0]);
    expect(docBySlug("gibt-es-nicht")).toBeUndefined();
  });

  // The date stands in the byline and as dateModified in the JSON-LD. A typo would give "Invalid Date" on a public page, a date in
  // the future a statement that can't be true.
  it("datiert jeden Artikel gültig, nach der Veröffentlichung und nicht in der Zukunft", () => {
    const today = latestCalendarDate();
    expect(DOCS_PUBLISHED).toMatch(ISO_DATE);

    for (const article of DOCS_ORDER) {
      expect(article.updated, article.slug).toMatch(ISO_DATE);
      expect(Number.isNaN(Date.parse(article.updated)), article.slug).toBe(false);
      expect(article.updated >= DOCS_PUBLISHED, article.slug).toBe(true);
      // An own publication date lies after the help's and not after the last change.
      if (article.published) {
        expect(article.published >= DOCS_PUBLISHED && article.published <= article.updated, article.slug).toBe(true);
      }
      expect(article.updated <= today, article.slug).toBe(true);
    }
  });
});

// #146: the help navigation was called "Modelle und Limits", the page for it "Pläne und Limits". A navigation name that doesn't
// match the page title costs orientation; a group name that duplicates an article says nothing.
describe("docs-nav: Namen", () => {
  it("jeder Artikel heißt in der Navigation wie auf seiner Seite", () => {
    for (const article of DOCS_ORDER) {
      const source = readFileSync(`src/app/(marketing)/docs/${article.slug}/page.tsx`, "utf8");
      expect(source, article.slug).toContain(`title="${article.title}"`);
    }
  });

  it("kein Gruppenname gleicht einem Artikel- oder einem anderen Gruppennamen", () => {
    const names = [...DOCS_GROUPS.map((g) => g.title), ...DOCS_ORDER.map((a) => a.title)];
    expect(new Set(names).size).toBe(names.length);
  });
});
