import { describe, expect, it } from "vitest";
import { latestCalendarDate } from "@tests/support/article-date";
import {
  COMPARISONS,
  COMPARISONS_UPDATED,
  comparisonBySlug,
  comparisonHref,
} from "./comparisons";

describe("Vergleiche", () => {
  it("vergibt jeden Slug nur einmal, in einer Form, die als Adresse taugt", () => {
    const slugs = COMPARISONS.map((comparison) => comparison.slug);

    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("findet einen Vergleich über seinen Slug und baut seine Adresse", () => {
    const first = COMPARISONS[0];

    expect(comparisonBySlug(first.slug)).toBe(first);
    expect(comparisonBySlug("gibt-es-nicht")).toBeUndefined();
    expect(comparisonHref(first.slug)).toBe(`/compare/${first.slug}`);
  });

  // The page is built as a question: the h1 is one, and so is every h2 below. A heading without a question mark would be a relapse
  // into keywords.
  it("stellt die Seite und jeden Abschnitt als Frage", () => {
    for (const comparison of COMPARISONS) {
      expect(comparison.question, comparison.slug).toMatch(/\?$/);
      for (const section of comparison.sections) {
        expect(section.question, comparison.slug).toMatch(/\?$/);
        expect(section.paragraphs.length, section.question).toBeGreaterThan(0);
      }
    }
  });

  // Rule 2 from comparisons.ts: every page says when the other way is enough.
  it("nennt auf jeder Seite, wann der andere Weg der bessere ist", () => {
    for (const comparison of COMPARISONS) {
      const questions = comparison.sections.map((section) => section.question).join(" ");
      expect(questions, comparison.slug).toMatch(/When (is [^?]+ enough\?|am I better off )/);
    }
  });

  it("füllt jede Tabellenzeile auf beiden Seiten", () => {
    for (const comparison of COMPARISONS) {
      expect(comparison.rows.length, comparison.slug).toBeGreaterThanOrEqual(4);
      for (const row of comparison.rows) {
        expect(row.promptprinter.trim(), row.topic).not.toBe("");
        expect(row.other.trim(), row.topic).not.toBe("");
      }
    }
  });

  // Rule 3: PromptPrinter costs nothing. No euro amount, no Pro plan and no pricing page that only redirects.
  it("nennt keinen Preis und keinen Plan, und sagt in der Zeile Cost, dass es nichts kostet", () => {
    const text = JSON.stringify(COMPARISONS);

    expect(text).not.toMatch(/€|\bPro\b|[Ff]ree[- ][Pp]lan/);
    for (const comparison of COMPARISONS) {
      const costs = comparison.rows.find((row) => row.topic === "Cost");
      if (costs) expect(costs.promptprinter, comparison.slug).toMatch(/^Free and open source/);
      expect(comparison.related.map((link) => link.href), comparison.slug).not.toContain("/pricing");
    }
  });

  it("verlinkt nur auf interne Seiten", () => {
    for (const comparison of COMPARISONS) {
      expect(comparison.related.length, comparison.slug).toBeGreaterThan(0);
      for (const link of comparison.related) expect(link.href).toMatch(/^\/[a-z]/);
    }
  });

  it("trägt ein gültiges Datum, das nicht in der Zukunft liegt", () => {
    const today = latestCalendarDate();

    expect(COMPARISONS_UPDATED).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(Date.parse(COMPARISONS_UPDATED))).toBe(false);
    expect(COMPARISONS_UPDATED <= today).toBe(true);
  });

  // #248: datePublished is the first publication, not the date of the last check.
  it("trägt je Vergleich ein Erscheinungsdatum, das nicht nach der letzten Prüfung liegt", () => {
    for (const comparison of COMPARISONS) {
      expect(comparison.published, comparison.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(comparison.published <= COMPARISONS_UPDATED, comparison.slug).toBe(true);
    }
  });
});
