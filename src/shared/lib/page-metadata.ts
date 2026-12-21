import type { Metadata } from "next";

const SITE_NAME = "PromptPrinter";

/** The card from src/app/opengraph-image.tsx, size as fixed there. */
const SOCIAL_IMAGE = {
  url: "/opengraph-image",
  width: 1200,
  height: 630,
  alt: "PromptPrinter, from your idea to the finished prompt",
};

/**
 * The metadata of a public page from one hand.
 *
 * Next doesn't merge `alternates`, `openGraph` and `twitter` per field: whatever a page doesn't set itself it inherits as a whole
 * object from the root layout. That has led to silent errors twice:
 *
 * - Without its own `alternates` every subpage carried the canonical "/" and posed as the start page.
 * - Without its own `openGraph` every shared subpage showed the start page's title, description and `og:url`. A link to
 *   /open-source in WhatsApp, Slack or LinkedIn looked like a link to the start page.
 *
 * So this function sets all three from the same three statements.
 *
 * The preview image must expressly come along: Next attaches the image from src/app/opengraph-image.tsx only to the `openGraph` of
 * the segment in which the file lies (the root layout). A page with its own `openGraph` replaces that object entirely and would
 * stand without an image (seen in the built HTML).
 *
 * `path` is relative, `metadataBase` in the root layout turns it into the absolute address.
 *
 * A page that shows its own topic in the preview image (help articles, comparisons) names it with `image`. An article additionally
 * names `article`: then `og:type` is "article" and carries the same data as the byline.
 */
export function pageMetadata({
  title,
  description,
  path,
  titleStandsAlone = false,
  image,
  article,
}: {
  /** Short, without brand name: the root layout appends " · PromptPrinter". */
  title: string;
  description: string;
  /** The page's path, e.g. "/open-source". */
  path: string;
  /**
   * For titles that already contain the brand name ("PromptPrinter oder Prompt-Vorlagen?"). Without it the name would stand twice in
   * the title, once in the sentence and once as the suffix, and the title would be cut off in search.
   */
  titleStandsAlone?: boolean;
  /** This page's preview image instead of the start page's card. */
  image?: { url: string; alt: string };
  /** Makes the page an article; dates as ISO dates, `authors` as the address of the author page. */
  article?: { publishedTime: string; modifiedTime: string; authors: string[] };
}): Metadata {
  const socialImage = image ? { ...SOCIAL_IMAGE, ...image } : SOCIAL_IMAGE;
  const socialTitle = titleStandsAlone ? title : `${title} · ${SITE_NAME}`;
  return {
    title: titleStandsAlone ? { absolute: title } : title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title: socialTitle,
      description,
      url: path,
      siteName: SITE_NAME,
      ...(article ? { type: "article" as const, ...article } : { type: "website" as const }),
      locale: "en_GB",
      images: [socialImage],
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
      images: [socialImage],
    },
  };
}
