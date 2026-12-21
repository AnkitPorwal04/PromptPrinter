import { render, screen, within } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import ComparisonPage, { generateStaticParams } from "./page";
import { COMPARISONS, comparisonHref } from "@/features/marketing/lib/comparisons";

// A comparison page as it stands on screen and for search engines: back link, question as h1, structured data and "Read on".

describe("Seiten unter /compare/[slug]", () => {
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

  it("erzeugt für jeden Vergleich eine Seite", () => {
    expect(generateStaticParams()).toEqual(COMPARISONS.map((comparison) => ({ slug: comparison.slug })));
  });

  for (const comparison of COMPARISONS) {
    describe(comparison.label, () => {
      const renderPage = async () =>
        render(await ComparisonPage({ params: Promise.resolve({ slug: comparison.slug }) }));

      it("führt zurück zur Übersicht und beantwortet die Frage unter der h1", async () => {
        await renderPage();
        expect(screen.getByRole("link", { name: "← All comparisons" })).toHaveAttribute("href", "/compare");
        expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(comparison.question);
        expect(screen.getByText(comparison.answer)).toBeInTheDocument();
      });

      it("führt Breadcrumb, Artikel und FAQ in den strukturierten Daten", async () => {
        const { container } = await renderPage();
        const data = [...container.querySelectorAll('script[type="application/ld+json"]')].map((script) =>
          JSON.parse(script.textContent ?? "{}")
        );
        expect(data.map((entry) => entry["@type"])).toEqual(["BreadcrumbList", "Article", "FAQPage"]);
        const [breadcrumb, article, faq] = data;
        expect(breadcrumb.itemListElement.map((item: { name: string }) => item.name)).toEqual([
          "PromptPrinter",
          "Comparisons",
          comparison.label,
        ]);
        expect(breadcrumb.itemListElement[1].item).toMatch(/\/compare$/);
        expect(breadcrumb.itemListElement[2].item.endsWith(comparisonHref(comparison.slug))).toBe(true);
        expect(article.headline).toBe(comparison.question);
        expect(faq.mainEntity).toEqual(
          comparison.sections.map((section) => ({
            "@type": "Question",
            name: section.question,
            acceptedAnswer: { "@type": "Answer", text: section.paragraphs.join(" ") },
          }))
        );
      });

      it("verlinkt unter Weiterlesen die Hilfe und jeden anderen Vergleich, nicht sich selbst", async () => {
        await renderPage();
        const nav = within(screen.getByRole("navigation", { name: "Read on" }));
        expect(nav.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
          "From the help",
          "More comparisons",
        ]);
        expect(nav.getAllByRole("link").map((a) => [a.getAttribute("href"), a.textContent])).toEqual([
          ...comparison.related.map((link) => [link.href, link.label]),
          ...COMPARISONS.filter((other) => other.slug !== comparison.slug).map((other) => [
            comparisonHref(other.slug),
            other.question,
          ]),
        ]);
      });

      it("bietet vor dem Weiterlesen Anmelden und Open Source an", async () => {
        await renderPage();
        // The help list may name the same page: what's meant are the two buttons outside the navigation.
        const button = (name: string) => screen.getAllByRole("link", { name }).filter((a) => !a.closest("nav"));
        expect(button("Try it").map((a) => a.getAttribute("href"))).toEqual(["/signup"]);
        expect(button("Free and open source").map((a) => a.getAttribute("href"))).toEqual(["/open-source"]);
      });
    });
  }

  it("antwortet auf einen unbekannten Vergleich mit einem 404", async () => {
    await expect(ComparisonPage({ params: Promise.resolve({ slug: "gibt-es-nicht" }) })).rejects.toThrow();
  });
});
