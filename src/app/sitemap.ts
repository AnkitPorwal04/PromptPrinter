import type { MetadataRoute } from "next";
import { COMPARISONS, COMPARISONS_UPDATED, comparisonHref } from "@/features/marketing/lib/comparisons";
import { TASK_GUIDES, TASK_GUIDES_UPDATED, taskGuideHref } from "@/features/marketing/lib/task-guides";
import { GUIDE_CHAPTERS, GUIDE_INDEX, GUIDE_PATH, guideHref } from "@/features/marketing/lib/guide-nav";
import { DOCS_ORDER, docHref } from "@/shared/lib/docs-nav";
import { isoFromEnglishDate } from "@/shared/lib/english-date";
import { LEGAL } from "@/shared/lib/legal";
import { siteUrl } from "@/shared/lib/site-url";

// Only public, indexable routes, the app pages lie behind the login. Help, comparisons, task pages and the prompting guide come
// from the same source as the pages themselves, so a new article stands here without a second change.
// `lastModified` is the date the page itself shows (byline, `dateModified`): help articles `updated`, comparisons
// `COMPARISONS_UPDATED`, task pages `TASK_GUIDES_UPDATED`, guide chapters `updated`, legal texts `LEGAL.lastUpdated`. Where there
// is no maintained date the field is missing: no date is better than a wrong one, and the build time is no change (#251).

export default function sitemap(): MetadataRoute.Sitemap {
  const BASE = siteUrl();
  const docsUpdated = DOCS_ORDER.map((article) => article.updated).sort().at(-1);
  const legalUpdated = isoFromEnglishDate(LEGAL.lastUpdated);

  const marketing: MetadataRoute.Sitemap = [
    { url: `${BASE}/`, changeFrequency: "weekly", priority: 1 },
    // No /features: the route redirects to /#features (next.config.ts), and a redirect in the sitemap is a crawl error.
    { url: `${BASE}/open-source`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${BASE}/skill`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${BASE}/terminal`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${BASE}/mcp`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${BASE}/docs`, lastModified: docsUpdated, changeFrequency: "monthly", priority: 0.7 },
    { url: `${BASE}/compare`, lastModified: COMPARISONS_UPDATED, changeFrequency: "monthly", priority: 0.7 },
    { url: `${BASE}/tasks`, lastModified: TASK_GUIDES_UPDATED, changeFrequency: "monthly", priority: 0.7 },
    { url: `${BASE}${GUIDE_PATH}`, lastModified: GUIDE_INDEX.updated, changeFrequency: "monthly", priority: 0.8 },
    { url: `${BASE}/about`, changeFrequency: "yearly", priority: 0.5 },
    { url: `${BASE}/contact`, changeFrequency: "yearly", priority: 0.5 },
  ];

  const docs: MetadataRoute.Sitemap = DOCS_ORDER.map((article) => ({
    url: `${BASE}${docHref(article.slug)}`,
    lastModified: article.updated,
    changeFrequency: "monthly" as const,
    priority: 0.6,
  }));

  const comparisons: MetadataRoute.Sitemap = COMPARISONS.map((comparison) => ({
    url: `${BASE}${comparisonHref(comparison.slug)}`,
    lastModified: COMPARISONS_UPDATED,
    changeFrequency: "monthly" as const,
    priority: 0.6,
  }));

  const taskGuides: MetadataRoute.Sitemap = TASK_GUIDES.map((guide) => ({
    url: `${BASE}${taskGuideHref(guide.slug)}`,
    lastModified: TASK_GUIDES_UPDATED,
    changeFrequency: "monthly" as const,
    priority: 0.6,
  }));

  const guideChapters: MetadataRoute.Sitemap = GUIDE_CHAPTERS.map((chapter) => ({
    url: `${BASE}${guideHref(chapter.slug)}`,
    lastModified: chapter.updated,
    changeFrequency: "monthly" as const,
    priority: 0.7,
  }));

  // Legal texts: indexable, but they should never outshine the product.
  const legal: MetadataRoute.Sitemap = [
    "/privacy",
    "/cookies",
    "/terms",
    "/acceptable-use",
    "/legal-notice",
  ].map((path) => ({
    url: `${BASE}${path}`,
    lastModified: legalUpdated,
    changeFrequency: "yearly" as const,
    priority: 0.3,
  }));

  return [...marketing, ...docs, ...comparisons, ...taskGuides, ...guideChapters, ...legal];
}
