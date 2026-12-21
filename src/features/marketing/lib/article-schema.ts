import { siteUrl } from "@/shared/lib/site-url";
import { AUTHOR_PATH } from "./entity-ids";
import { organizationRef, personRef } from "./site-schema";

export { AUTHOR_PATH };

/** "2026-10-01" becomes "1 October 2026" (British spelling). UTC, so the day doesn't tip. */
export function formatLongDate(isoDate: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${isoDate}T00:00:00Z`));
}

/**
 * Article markup for a page with a byline (help articles, comparisons).
 *
 * Tells search and answer engines who wrote the text and from when it is. The author is the same person as in the legal notice
 * (LEGAL), the date the same as in the visible byline: what stands here must be readable on the page, otherwise it is structured-data
 * abuse. Author and publisher carry the @id of the nodes from site-schema.ts, not only their names.
 */
export function articleJsonLd({
  type = "Article",
  headline,
  description,
  path,
  published,
  updated,
}: {
  type?: "Article" | "TechArticle";
  headline: string;
  description: string;
  path: string;
  /** ISO date of first publication. */
  published: string;
  /** ISO date of the last change in content. */
  updated: string;
}): Record<string, unknown> {
  const base = siteUrl();
  return {
    "@context": "https://schema.org",
    "@type": type,
    headline,
    description,
    inLanguage: "en",
    datePublished: published,
    dateModified: updated,
    mainEntityOfPage: `${base}${path}`,
    author: personRef(),
    publisher: organizationRef(),
  };
}
