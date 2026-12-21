import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GUIDE_CHAPTERS, guideHref } from "@/features/marketing/lib/guide-nav";
import { revealCurrent } from "./guide-sidebar";
import { GuideShell } from "./guide-shell";

// The prompting guide's shell: the sidebar from lg to collapse, every chapter with its sections to unfold, on a phone the same
// content in the "Contents" bar. None of it is stored (a cookie or localStorage would change the cookie page), and without
// JavaScript everything is reachable.

const route = vi.hoisted(() => ({ segment: null as string | null }));
vi.mock("next/navigation", () => ({ useSelectedLayoutSegment: () => route.segment }));

const anatomy = GUIDE_CHAPTERS.find((chapter) => chapter.slug === "anatomy")!;
const examples = GUIDE_CHAPTERS.find((chapter) => chapter.slug === "examples")!;

const page = () => (
  <GuideShell>
    <p>Seite</p>
  </GuideShell>
);

const sidebar = () => screen.getByRole("complementary", { name: "Guide contents" });
const toggle = () => within(sidebar()).getByRole("button", { name: "Contents" });
const panel = () => document.getElementById("guide-sidebar-panel")!;
const mobileBar = () => screen.getByText("Contents", { selector: "summary span" }).closest("details")!;
/** A chapter's <details> in the sidebar. */
const sections = (title: string) => within(sidebar()).getByLabelText(`Sections of ${title}`).closest("details")!;

beforeEach(() => {
  route.segment = "anatomy";
});

describe("Seitenleiste zum Zuklappen", () => {
  it("ist offen und hat einen Knopf, der sie zu- und wieder aufklappt", async () => {
    render(page());
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    expect(toggle()).toHaveAttribute("aria-controls", "guide-sidebar-panel");
    expect(panel()).toBeVisible();

    await userEvent.click(toggle());
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(panel()).not.toBeVisible();
    expect(screen.getByText("Seite")).toBeInTheDocument();

    await userEvent.click(toggle());
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    expect(panel()).toBeVisible();
  });

  it("lässt sich mit der Tastatur bedienen", async () => {
    render(page());
    toggle().focus();
    await userEvent.keyboard("{Enter}");
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(toggle()).toHaveFocus();
    await userEvent.keyboard(" ");
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
  });

  it("bleibt beim Wechsel des Kapitels zugeklappt und speichert dafür nichts", async () => {
    window.localStorage.clear();
    const view = render(page());
    await userEvent.click(toggle());

    route.segment = "examples";
    view.rerender(page());

    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(document.cookie).toBe("");
  });
});

describe("Kapitel zum Aufklappen", () => {
  it("jedes Kapitel hat einen eigenen Knopf, nur das offene steht aufgeklappt", () => {
    render(page());
    for (const chapter of GUIDE_CHAPTERS) {
      expect(sections(chapter.title).open, chapter.title).toBe(chapter.slug === "anatomy");
    }
  });

  it("die Abschnitte des offenen Kapitels springen auf der Seite, die anderen führen auf ihre Seite", () => {
    render(page());
    for (const section of anatomy.sections) {
      expect(within(sections(anatomy.title)).getByRole("link", { name: section.title, hidden: true })).toHaveAttribute(
        "href",
        `#${section.id}`
      );
    }
    for (const section of examples.sections) {
      expect(within(sections(examples.title)).getByRole("link", { name: section.title, hidden: true })).toHaveAttribute(
        "href",
        `${guideHref("examples")}#${section.id}`
      );
    }
  });

  it("der Titel bleibt ein eigener Link neben dem Knopf, das offene Kapitel ist markiert", () => {
    render(page());
    const link = within(sidebar()).getByRole("link", { name: anatomy.title });
    expect(link).toHaveAttribute("href", guideHref("anatomy"));
    expect(link).toHaveAttribute("aria-current", "page");
    expect(link.closest("summary")).toBeNull();
  });

  it("auf der Startseite ist 'Start here' markiert und kein Kapitel aufgeklappt", () => {
    route.segment = null;
    render(page());
    expect(within(sidebar()).getByRole("link", { name: "Start here" })).toHaveAttribute("aria-current", "page");
    for (const chapter of GUIDE_CHAPTERS) expect(sections(chapter.title).open, chapter.title).toBe(false);
  });

  it("folgt beim Wechsel dem neuen Kapitel", () => {
    const view = render(page());
    route.segment = "examples";
    view.rerender(page());
    expect(sections(examples.title).open).toBe(true);
    expect(sections(anatomy.title).open).toBe(false);
  });

  it("bleibt beim Wechsel stehen: Scrollstand und von Hand aufgeklappte Kapitel gehen nicht verloren", () => {
    const view = render(page());
    const before = panel();
    sections("Prompting exercises").open = true;

    route.segment = "examples";
    view.rerender(page());

    expect(panel()).toBe(before);
    expect(sections("Prompting exercises").open).toBe(true);
  });
});

describe("Balken am Handy", () => {
  it("nennt das offene Kapitel und führt dieselben aufklappbaren Kapitel", () => {
    render(page());
    expect(within(mobileBar().querySelector("summary")!).getByText(anatomy.title)).toBeInTheDocument();
    for (const chapter of GUIDE_CHAPTERS) {
      expect(within(mobileBar()).getByLabelText(`Sections of ${chapter.title}`)).toBeInTheDocument();
    }
  });

  it("steht nach einem Kapitelwechsel wieder zu", () => {
    const view = render(page());
    mobileBar().open = true;
    route.segment = "examples";
    view.rerender(page());
    expect(mobileBar().open).toBe(false);
  });
});

describe("Ohne JavaScript", () => {
  it("steht die Leiste offen mit allen Kapiteln und Abschnitten, der Knopf bleibt unsichtbar", () => {
    const html = renderToStaticMarkup(page());
    const document = new DOMParser().parseFromString(html, "text/html");
    const aside = document.querySelector("aside")!;
    const panelElement = document.getElementById("guide-sidebar-panel")!;

    expect(panelElement.hidden).toBe(false);
    expect(aside.querySelector("button")!.className).toContain("invisible");
    expect(aside.querySelectorAll("details")).toHaveLength(GUIDE_CHAPTERS.length);
    for (const chapter of GUIDE_CHAPTERS) {
      expect(panelElement.querySelector(`a[href="${guideHref(chapter.slug)}"]`), chapter.slug).not.toBeNull();
      for (const section of chapter.sections) {
        const href = chapter.slug === "anatomy" ? `#${section.id}` : `${guideHref(chapter.slug)}#${section.id}`;
        expect(panelElement.querySelector(`a[href="${href}"]`), href).not.toBeNull();
      }
    }
  });
});

describe("revealCurrent", () => {
  const rect = (top: number, bottom: number) => () => ({ top, bottom }) as DOMRect;
  /** A bar from 100 to 500 px with the open chapter at the given place. */
  function build(top: number, bottom: number) {
    const frame = document.createElement("div");
    frame.innerHTML = '<ul><li><a aria-current="page">x</a></li></ul>';
    frame.getBoundingClientRect = rect(100, 500);
    frame.querySelector("li")!.getBoundingClientRect = rect(top, bottom);
    frame.scrollTop = 200;
    return frame;
  }

  it("holt ein Kapitel unterhalb der Leiste herauf, bis es ganz zu sehen ist", () => {
    const frame = build(480, 620);
    revealCurrent(frame);
    expect(frame.scrollTop).toBe(320);
  });

  it("stellt bei einem zu hohen Kapitel dessen Titel an den Anfang", () => {
    const frame = build(480, 1000);
    revealCurrent(frame);
    expect(frame.scrollTop).toBe(580);
  });

  it("holt ein Kapitel oberhalb der Leiste herunter", () => {
    const frame = build(40, 80);
    revealCurrent(frame);
    expect(frame.scrollTop).toBe(140);
  });

  it("rührt nichts an, wenn das Kapitel zu sehen ist oder keines offen ist", () => {
    const visible = build(150, 300);
    revealCurrent(visible);
    expect(visible.scrollTop).toBe(200);

    const none = build(480, 620);
    none.querySelector("a")!.removeAttribute("aria-current");
    revealCurrent(none);
    expect(none.scrollTop).toBe(200);
    expect(() => revealCurrent(null)).not.toThrow();
  });
});
