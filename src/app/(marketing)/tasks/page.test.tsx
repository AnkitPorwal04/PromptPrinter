import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import AufgabenPage from "./page";
import TaskGuidePage, { generateStaticParams } from "./[slug]/page";
import { TASK_GUIDES, taskGuideHref } from "@/features/marketing/lib/task-guides";

// The overview and the pages under /tasks (#254). The test reads what STANDS on the page: an example without a label or a heading
// that disappears from the page would otherwise only be noticed when reading in the browser.

describe("Seiten unter /tasks", () => {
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

  it("die Übersicht hat genau eine Hauptüberschrift und verlinkt jede Aufgabe", () => {
    render(<AufgabenPage />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const links = screen.getAllByRole("link");
    for (const guide of TASK_GUIDES) {
      const link = links.find((candidate) => candidate.getAttribute("href") === taskGuideHref(guide.slug));
      expect(link, guide.slug).toBeDefined();
      expect(link).toHaveTextContent(guide.question);
    }
  });

  it("die Übersicht sagt, woher die Beispiele kommen, und behauptet keine Messwerte", () => {
    const { container } = render(<AufgabenPage />);
    const text = container.textContent ?? "";
    expect(text).toContain("written by hand, following the rules");
    expect(text).toContain("don't come from real conversations");
    expect(text).not.toMatch(/\d+\s?%/);
  });

  it("erzeugt für jede Aufgabe eine Seite", () => {
    expect(generateStaticParams()).toEqual(TASK_GUIDES.map((guide) => ({ slug: guide.slug })));
  });

  for (const guide of TASK_GUIDES) {
    describe(guide.label, () => {
      it("hat eine Hauptüberschrift mit der Frage und die Antwort direkt darunter", async () => {
        render(await TaskGuidePage({ params: Promise.resolve({ slug: guide.slug }) }));
        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(guide.question);
        expect(screen.getByText(guide.answer)).toBeInTheDocument();
      });

      it("stellt jede Zwischenüberschrift als Frage", async () => {
        render(await TaskGuidePage({ params: Promise.resolve({ slug: guide.slug }) }));
        const h2 = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent ?? "");
        const own = h2.filter((text) => !/^(From the help|More tasks)$/.test(text));
        expect(own.length).toBeGreaterThanOrEqual(3);
        for (const text of own) expect(text).toMatch(/\?$/);
      });

      it("kennzeichnet das Beispiel als Beispiel und zeigt den Prompt im Codeblock", async () => {
        const { container } = render(await TaskGuidePage({ params: Promise.resolve({ slug: guide.slug }) }));
        const example = within(screen.getByTestId("task-example"));
        expect(example.getByText("Example")).toBeInTheDocument();
        expect(example.getByText(/doesn't come from a real conversation/)).toBeInTheDocument();
        expect(container.querySelector("pre code")?.textContent).toBe(guide.example.prompt);
      });

      it("führt zurück zur Übersicht und nennt sie im Breadcrumb", async () => {
        const { container } = render(await TaskGuidePage({ params: Promise.resolve({ slug: guide.slug }) }));
        expect(screen.getByRole("link", { name: "← All tasks" })).toHaveAttribute("href", "/tasks");
        const breadcrumb = [...container.querySelectorAll('script[type="application/ld+json"]')]
          .map((script) => JSON.parse(script.textContent ?? "{}"))
          .find((data) => data["@type"] === "BreadcrumbList");
        expect(breadcrumb.itemListElement.map((item: { name: string }) => item.name)).toEqual([
          "PromptPrinter",
          "Tasks",
          guide.label,
        ]);
      });

      it("verlinkt unter Weiterlesen die Hilfe und jede andere Aufgabe, nicht sich selbst", async () => {
        render(await TaskGuidePage({ params: Promise.resolve({ slug: guide.slug }) }));
        const nav = within(screen.getByRole("navigation", { name: "Read on" }));
        expect(nav.getAllByRole("link").map((a) => [a.getAttribute("href"), a.textContent])).toEqual([
          ...guide.related.map((link) => [link.href, link.label]),
          ...TASK_GUIDES.filter((other) => other.slug !== guide.slug).map((other) => [
            taskGuideHref(other.slug),
            other.label,
          ]),
        ]);
      });

      it("sagt, wann man das nicht braucht, und führt die FAQ-Daten mit derselben Frage", async () => {
        const { container } = render(await TaskGuidePage({ params: Promise.resolve({ slug: guide.slug }) }));
        expect(screen.getByRole("heading", { level: 2, name: "When don't you need this?" })).toBeInTheDocument();
        const faq = [...container.querySelectorAll('script[type="application/ld+json"]')]
          .map((script) => JSON.parse(script.textContent ?? "{}"))
          .find((data) => data["@type"] === "FAQPage");
        expect(faq.mainEntity.map((item: { name: string }) => item.name)).toEqual([
          guide.question,
          "When don't you need this?",
        ]);
      });
    });
  }

  it("antwortet auf eine unbekannte Aufgabe mit einem 404", async () => {
    await expect(TaskGuidePage({ params: Promise.resolve({ slug: "gibt-es-nicht" }) })).rejects.toThrow();
  });
});
