import type { Metadata } from "next";
import { docHref, docPublished, type DocArticle } from "@/shared/lib/docs-nav";
import { pageMetadata } from "@/shared/lib/page-metadata";
import { siteUrl } from "@/shared/lib/site-url";
import { AUTHOR_PATH } from "./entity-ids";
import { COMPARISONS_UPDATED, comparisonHref, type Comparison } from "./comparisons";
import { socialImageUrl } from "./social-card";
import { TASK_GUIDES_UPDATED, taskGuideHref, type TaskGuide } from "./task-guides";
import { GUIDE_INDEX, GUIDE_PATH, guideHref, type GuideChapter } from "./guide-nav";

// The metadata of the pages with a byline (help articles, comparisons, task pages, chapters of the prompting guide): own preview
// card with the page's title and `og:type` "article" with the same data the byline and the JSON-LD (article-schema.ts) state.

/** Metadata of a help article; `docs-nav.ts` is the source of title, summary and date. */
export function docMetadata(doc: DocArticle): Metadata {
  return pageMetadata({
    title: doc.title,
    description: doc.summary,
    path: docHref(doc.slug),
    image: { url: socialImageUrl("docs", doc.slug), alt: `${doc.title}, PromptPrinter help` },
    article: {
      publishedTime: docPublished(doc),
      modifiedTime: doc.updated,
      authors: [siteUrl(AUTHOR_PATH)],
    },
  });
}

/** Metadata of a comparison. Every question already names PromptPrinter itself, the title stands alone. */
export function comparisonMetadata(comparison: Comparison): Metadata {
  return pageMetadata({
    title: comparison.question,
    description: comparison.summary,
    path: comparisonHref(comparison.slug),
    titleStandsAlone: true,
    image: { url: socialImageUrl("compare", comparison.slug), alt: `${comparison.question}, a PromptPrinter comparison` },
    article: {
      publishedTime: comparison.published,
      modifiedTime: COMPARISONS_UPDATED,
      authors: [siteUrl(AUTHOR_PATH)],
    },
  });
}

/** Metadata of a chapter of the prompting guide; `guide-nav.ts` is the source of title, summary and date. */
export function guideMetadata(chapter: GuideChapter): Metadata {
  return pageMetadata({
    title: chapter.title,
    description: chapter.summary,
    path: guideHref(chapter.slug),
    image: { url: socialImageUrl("guide", chapter.slug), alt: `${chapter.title}, PromptPrinter prompting guide` },
    article: {
      publishedTime: GUIDE_INDEX.published,
      modifiedTime: chapter.updated,
      authors: [siteUrl(AUTHOR_PATH)],
    },
  });
}

/** Metadata of the prompting guide's start page. */
export function guideIndexMetadata(): Metadata {
  return pageMetadata({ title: GUIDE_INDEX.title, description: GUIDE_INDEX.summary, path: GUIDE_PATH });
}

/** Metadata of a task page. The question stands alone in the title, it doesn't name the brand and needs its room. */
export function taskGuideMetadata(guide: TaskGuide): Metadata {
  return pageMetadata({
    title: guide.question,
    description: guide.summary,
    path: taskGuideHref(guide.slug),
    titleStandsAlone: true,
    image: { url: socialImageUrl("tasks", guide.slug), alt: `${guide.question}, a PromptPrinter task guide` },
    article: {
      publishedTime: guide.published,
      modifiedTime: TASK_GUIDES_UPDATED,
      authors: [siteUrl(AUTHOR_PATH)],
    },
  });
}
