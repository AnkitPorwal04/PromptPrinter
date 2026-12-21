import type { GuideSourceId } from "./guide-sources";

// The one source of the prompting guide under /prompt-engineering: sidebar, the start page's table of contents, page footer,
// sitemap, llms.txt and the preview cards read this list. The sections stand here and nowhere else: every page fetches them through
// guideSection(), so the table of contents can't deviate from the pages (guide-pages.test.tsx checks it on the rendered page).

export const GUIDE_PATH = "/prompt-engineering";

export type GuideSection = { id: string; title: string };

/** A Finn scene under public/guide/, square and cut out. */
export type GuideArt = { src: string; alt: string };

export type GuideChapter = {
  slug: string;
  title: string;
  /** One to two sentences: chapter list and meta description. */
  summary: string;
  /** ISO date of the last change in content, like `updated` in docs-nav.ts. */
  updated: string;
  art: GuideArt;
  sections: GuideSection[];
  /** The official sources under the chapter; every citation in the text (Cite) also stands here. */
  sources: GuideSourceId[];
};

export type GuidePart = { title: string; chapters: GuideChapter[] };

/** The guide's start page (the whole table of contents). */
export const GUIDE_INDEX = {
  title: "Prompt engineering guide",
  summary:
    "Learn to write good prompts yourself: how models read, the parts of a prompt, the techniques that matter, common mistakes and exercises.",
  published: "2026-11-30",
  updated: "2026-11-30",
  art: { src: "/guide/finn-map.webp", alt: "Finn the dolphin unrolling a map" },
} as const;

const TODAY = "2026-11-30";

export const GUIDE_PARTS: GuidePart[] = [
  {
    title: "Foundations",
    chapters: [
      {
        slug: "how-models-read",
        title: "How a model reads your prompt",
        summary:
          "About your task, a model knows what you give it. How it fills gaps, why it takes you literally and why capitals can backfire.",
        updated: TODAY,
        art: { src: "/guide/finn-reading.webp", alt: "Finn reading a sheet of paper closely through round glasses" },
        sections: [
          { id: "only-the-page", title: "It knows your task from the page" },
          { id: "gaps", title: "It fills gaps with the likely answer" },
          { id: "literal", title: "It takes you literally" },
          { id: "reasons", title: "Say what to do, and why" },
          { id: "emphasis", title: "Shouting can backfire" },
        ],
        sources: ["anthropic-best", "google-strategies"],
      },
      {
        slug: "anatomy",
        title: "Anatomy of a prompt",
        summary:
          "The parts of a prompt that carry the weight: task, context, limits, output format and a short role, put together step by step.",
        updated: TODAY,
        art: { src: "/guide/finn-puzzle.webp", alt: "Finn fitting the last piece into a puzzle" },
        sections: [
          { id: "task", title: "The task and the goal" },
          { id: "context", title: "Context and reader" },
          { id: "limits", title: "Limits" },
          { id: "format", title: "Output format" },
          { id: "role", title: "A role or framing" },
          { id: "assemble", title: "Put it together" },
        ],
        sources: ["anthropic-best", "google-strategies", "openai-guide", "openai-gpt5"],
      },
    ],
  },
  {
    title: "Techniques",
    chapters: [
      {
        slug: "examples",
        title: "Teaching with examples",
        summary:
          "Show instead of describing: when examples help, how to build a set that doesn't mislead, and when to try without.",
        updated: TODAY,
        art: { src: "/guide/finn-cards.webp", alt: "Finn showing three picture cards" },
        sections: [
          { id: "when", title: "When examples help" },
          { id: "good-set", title: "A good set of examples" },
          { id: "traps", title: "The traps" },
          { id: "zero-shot", title: "With or without examples?" },
        ],
        sources: ["anthropic-best", "google-strategies", "openai-guide", "openai-reasoning"],
      },
      {
        slug: "thinking",
        title: "Letting the model think",
        summary:
          "When step-by-step reasoning helps, why newer models need less of it and how to make a model check its own work.",
        updated: TODAY,
        art: { src: "/guide/finn-idea.webp", alt: "Finn thinking, with a light bulb in a thought bubble" },
        sections: [
          { id: "why", title: "Why reasoning helps" },
          { id: "thinking-models", title: "Models that think on their own" },
          { id: "self-check", title: "Ask it to check its work" },
          { id: "show-steps", title: "When you need to check the result" },
        ],
        sources: ["anthropic-best", "openai-reasoning", "google-strategies"],
      },
      {
        slug: "breaking-it-down",
        title: "Breaking a task into steps",
        summary:
          "One prompt, one job: how to split big tasks, chain the results, let a model revise its own draft and combine parts.",
        updated: TODAY,
        art: { src: "/guide/finn-steps.webp", alt: "Finn climbing three coloured blocks like stairs" },
        sections: [
          { id: "one-job", title: "One prompt, one job" },
          { id: "chain", title: "Chain the steps" },
          { id: "revise", title: "Draft, review, revise" },
          { id: "combine", title: "Split and combine" },
        ],
        sources: ["google-strategies", "openai-gpt5", "anthropic-best"],
      },
      {
        slug: "long-inputs",
        title: "Long inputs and structure",
        summary:
          "Headings and tags that keep a long prompt readable, where to put long documents and how to ask for the shape you want back.",
        updated: TODAY,
        art: { src: "/guide/finn-stack.webp", alt: "Finn bookmarking a tall stack of documents" },
        sections: [
          { id: "mark-parts", title: "Mark the parts" },
          { id: "order", title: "Documents first, question last" },
          { id: "quote-first", title: "Quote before you answer" },
          { id: "shape", title: "Ask for the shape you want" },
        ],
        sources: ["anthropic-best", "openai-guide", "google-strategies", "anthropic-hallucinations"],
      },
      {
        slug: "meta-prompting",
        title: "Meta-prompting",
        summary:
          "Ask a model to write, critique or repair a prompt, without handing over your judgement: the pyramid, two templates and a check.",
        updated: TODAY,
        art: { src: "/guide/finn-flag.webp", alt: "Finn the dolphin planting a flag on top of the pyramid" },
        sections: [
          { id: "what", title: "What it is" },
          { id: "pyramid", title: "The pyramid" },
          { id: "draft", title: "Let a model write the first draft" },
          { id: "repair", title: "Repair a prompt that failed" },
          { id: "check", title: "Check what comes back" },
          { id: "practice", title: "Try it" },
        ],
        sources: ["anthropic-overview", "anthropic-success", "anthropic-best", "openai-gpt5", "openai-optimizer"],
      },
    ],
  },
  {
    title: "Practice",
    chapters: [
      {
        slug: "common-mistakes",
        title: "Common mistakes",
        summary:
          "Vague goals, missing context, instructions that fight each other and other habits that quietly ruin a prompt, each with a fix.",
        updated: TODAY,
        art: { src: "/guide/finn-detective.webp", alt: "Finn as a detective inspecting a crumpled page" },
        sections: [
          { id: "vague", title: "Vague goals" },
          { id: "missing", title: "Missing context" },
          { id: "conflicts", title: "Instructions that fight each other" },
          { id: "negatives", title: "A wall of don'ts" },
          { id: "everything", title: "Everything at once" },
          { id: "invented", title: "Room to invent" },
          { id: "private", title: "Pasting private data" },
        ],
        sources: ["openai-gpt5", "anthropic-best", "anthropic-hallucinations"],
      },
      {
        slug: "testing",
        title: "Testing and improving",
        summary:
          "Decide what good means, keep a few test cases, change one thing at a time and keep the versions that win.",
        updated: TODAY,
        art: { src: "/guide/finn-lab.webp", alt: "Finn in a lab coat comparing two test tubes" },
        sections: [
          { id: "criteria", title: "Decide what good means" },
          { id: "cases", title: "A handful of test cases" },
          { id: "one-change", title: "Change one thing at a time" },
          { id: "versions", title: "Keep your versions" },
        ],
        sources: ["anthropic-success", "openai-guide", "anthropic-best"],
      },
      {
        slug: "exercises",
        title: "Prompting exercises",
        summary:
          "Six short exercises, from making a request specific to repairing a prompt that fails, each with what to look for.",
        updated: TODAY,
        art: { src: "/guide/finn-training.webp", alt: "Finn lifting small dumbbells with a sweatband on" },
        sections: [
          { id: "specific", title: "Make it specific" },
          { id: "add-context", title: "Add the missing context" },
          { id: "show", title: "Show, don't describe" },
          { id: "split", title: "Split a big task" },
          { id: "fix", title: "Repair a failing prompt" },
          { id: "your-task", title: "Your own task" },
        ],
        sources: ["anthropic-best"],
      },
      {
        slug: "templates",
        title: "Prompt templates and checklist",
        summary:
          "A general skeleton, templates for writing, analysis, code review, learning and images, and a checklist to run before you send.",
        updated: TODAY,
        art: { src: "/guide/finn-toolbox.webp", alt: "Finn with a checklist and an open toolbox" },
        sections: [
          { id: "skeleton", title: "A general skeleton" },
          { id: "writing", title: "Writing" },
          { id: "analysis", title: "Analysing a document" },
          { id: "code-review", title: "Reviewing code" },
          { id: "learning", title: "Learning something" },
          { id: "images", title: "Making an image" },
          { id: "checklist", title: "The checklist" },
        ],
        sources: ["anthropic-best", "google-strategies", "anthropic-hallucinations"],
      },
    ],
  },
];

/** Alle Kapitel in Lesereihenfolge. */
export const GUIDE_CHAPTERS: GuideChapter[] = GUIDE_PARTS.flatMap((part) => part.chapters);

export function guideHref(slug: string): string {
  return `${GUIDE_PATH}/${slug}`;
}

export function guideChapterBySlug(slug: string): GuideChapter | undefined {
  return GUIDE_CHAPTERS.find((chapter) => chapter.slug === slug);
}

/** Like guideChapterBySlug, but for the page itself: a typo in the slug breaks the build instead of the page. */
export function guideChapter(slug: string): GuideChapter {
  const chapter = guideChapterBySlug(slug);
  if (!chapter) throw new Error(`Unbekanntes Kapitel der Anleitung: ${slug}`);
  return chapter;
}

export function guideSection(chapter: GuideChapter, id: string): GuideSection {
  const section = chapter.sections.find((candidate) => candidate.id === id);
  if (!section) throw new Error(`Kapitel ${chapter.slug} hat keinen Abschnitt ${id}`);
  return section;
}

/** "Techniques · Chapter 7 of 11": part and position in the reading order. */
export function guideEyebrow(slug: string): string {
  const part = GUIDE_PARTS.find((candidate) => candidate.chapters.some((chapter) => chapter.slug === slug));
  const position = GUIDE_CHAPTERS.findIndex((chapter) => chapter.slug === slug) + 1;
  return `${part?.title ?? "Guide"} · Chapter ${position} of ${GUIDE_CHAPTERS.length}`;
}

/** The chapter before and after; null at the ends. */
export function guideNeighbours(slug: string): { prev: GuideChapter | null; next: GuideChapter | null } {
  const index = GUIDE_CHAPTERS.findIndex((chapter) => chapter.slug === slug);
  if (index === -1) return { prev: null, next: null };
  return {
    prev: GUIDE_CHAPTERS[index - 1] ?? null,
    next: GUIDE_CHAPTERS[index + 1] ?? null,
  };
}
