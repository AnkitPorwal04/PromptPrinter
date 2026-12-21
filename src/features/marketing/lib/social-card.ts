import { comparisonBySlug } from "./comparisons";
import { taskGuideBySlug } from "./task-guides";
import { guideChapterBySlug } from "./guide-nav";
import { docBySlug } from "@/shared/lib/docs-nav";

// The preview card of a help, comparison or task page or a chapter of the prompting guide: the same card as the start page's, but
// with the page's title. This file says which cards exist and what stands on them; it is drawn in social-card-image.tsx and served
// by app/og/[kind]/[slug]/route.tsx.

export type SocialCardKind = "docs" | "compare" | "tasks" | "guide";

export type SocialCard = {
  /** The small line above the title. */
  label: string;
  title: string;
};

/**
 * The card's address. It ends in `.png` and that is deliberate: the proxy's matcher (src/proxy.ts) leaves out paths with an image
 * extension, so the card needs neither a session nor an entry in app-routes.ts, and crawlers get it without a detour.
 */
export function socialImageUrl(kind: SocialCardKind, slug: string): string {
  return `/og/${kind}/${slug}.png`;
}

/** Removes the `.png` extension from the path segment that socialImageUrl() appended. */
export function slugFromSegment(segment: string): string {
  return segment.replace(/\.png$/, "");
}

export function socialCardFor(kind: string, slug: string): SocialCard | null {
  if (kind === "docs") {
    const doc = docBySlug(slug);
    return doc ? { label: "Help", title: doc.title } : null;
  }
  if (kind === "compare") {
    const comparison = comparisonBySlug(slug);
    return comparison ? { label: "Comparison", title: comparison.question } : null;
  }
  if (kind === "tasks") {
    const guide = taskGuideBySlug(slug);
    return guide ? { label: "Task", title: guide.question } : null;
  }
  if (kind === "guide") {
    const chapter = guideChapterBySlug(slug);
    return chapter ? { label: "Prompting guide", title: chapter.title } : null;
  }
  return null;
}
