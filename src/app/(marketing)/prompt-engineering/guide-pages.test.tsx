import type { ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GUIDE_CHAPTERS, guideHref } from "@/features/marketing/lib/guide-nav";
import { GUIDE_SOURCES } from "@/features/marketing/lib/guide-sources";
import { I18nProvider } from "@/shared/i18n/provider";
import { en } from "@/shared/i18n/messages/en";
import IndexPage from "./page";
import Anatomy from "./anatomy/page";
import BreakingItDown from "./breaking-it-down/page";
import CommonMistakes from "./common-mistakes/page";
import Examples from "./examples/page";
import Exercises from "./exercises/page";
import HowModelsRead from "./how-models-read/page";
import LongInputs from "./long-inputs/page";
import MetaPrompting from "./meta-prompting/page";
import Templates from "./templates/page";
import Testing from "./testing/page";
import Thinking from "./thinking/page";

// Renders every page of the guide as the server delivers it and pins: the table of contents matches the headings, every citation
// also stands in the chapter's source list, every page shows at most two images of Finn (scene and hint), and the start page leads
// to every chapter.
const render = (Page: ComponentType) =>
  renderToStaticMarkup(
    <I18nProvider locale="en" messages={en}>
      <Page />
    </I18nProvider>
  );

// Every page stands here by name: the layer boundaries check only spelled-out paths.
const PAGES: Record<string, ComponentType> = {
  anatomy: Anatomy,
  "breaking-it-down": BreakingItDown,
  "common-mistakes": CommonMistakes,
  examples: Examples,
  exercises: Exercises,
  "how-models-read": HowModelsRead,
  "long-inputs": LongInputs,
  "meta-prompting": MetaPrompting,
  templates: Templates,
  testing: Testing,
  thinking: Thinking,
};

const pages = GUIDE_CHAPTERS.map((chapter) => ({
  chapter,
  html: PAGES[chapter.slug] ? render(PAGES[chapter.slug]) : "",
}));

describe("Seiten der Prompting-Anleitung", () => {
  it("prüft jedes Kapitel", () => {
    expect(Object.keys(PAGES).sort()).toEqual(GUIDE_CHAPTERS.map((chapter) => chapter.slug).sort());
  });

  it.each(pages)("$chapter.slug: Überschriften wie im Inhaltsverzeichnis, in derselben Reihenfolge", ({ chapter, html }) => {
    const headings = [...html.matchAll(/<h2 id="([\w-]+)"/g)].map((match) => match[1]);
    expect(headings).toEqual([...chapter.sections.map((section) => section.id), "sources"]);
  });

  it.each(pages)("$chapter.slug: zitiert nur Quellen, die unter dem Kapitel stehen", ({ chapter, html }) => {
    const listed = new Set<string>(chapter.sources.map((id) => GUIDE_SOURCES[id].url));
    const external = [...html.matchAll(/href="(https:\/\/[^"]+)"/g)].map((match) => match[1].replace(/&amp;/g, "&"));
    const cited = external.filter((url) => Object.values(GUIDE_SOURCES).some((source) => source.url === url));

    expect(cited.length).toBeGreaterThan(0);
    // External addresses exist in a chapter only as citations: all stand in its source list.
    expect(external.filter((url) => !listed.has(url))).toEqual([]);
  });

  // A source in the list that the text never names isn't a citation: it claims more backing than there is.
  it.each(pages)("$chapter.slug: führt keine Quelle auf, die der Text nicht nennt", ({ chapter, html }) => {
    const body = html.split('id="sources"')[0];
    const unused = chapter.sources.filter((id) => !body.includes(`href="${GUIDE_SOURCES[id].url}"`));
    expect(unused).toEqual([]);
  });

  it.each(pages)("$chapter.slug: hat genau eine h1 mit seinem Titel", ({ chapter, html }) => {
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html.replace(/&#x27;/g, "'")).toContain(`>${chapter.title}</h1>`);
  });

  it.each(pages)("$chapter.slug: zeigt seine Szene genau einmal", ({ chapter, html }) => {
    const file = chapter.art.src.split("/").at(-1)!;
    // next/image encodes the path in src and srcset; per image there is exactly one alt with the scene's text.
    expect(html.split(`alt="${chapter.art.alt}"`)).toHaveLength(2);
    expect(html).toContain(encodeURIComponent(`/guide/${file}`));
  });

  it("die Startseite führt zu jedem Kapitel und seinen Abschnitten", () => {
    const html = render(IndexPage);
    for (const chapter of GUIDE_CHAPTERS) {
      expect(html).toContain(`href="${guideHref(chapter.slug)}"`);
      for (const section of chapter.sections) expect(html).toContain(`href="${guideHref(chapter.slug)}#${section.id}"`);
    }
  });
});
