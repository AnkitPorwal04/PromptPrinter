import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import { Byline } from "@/features/marketing/components/byline";
import { GuideScene } from "@/features/marketing/components/guide/guide-art";
import { GuideArticle } from "@/features/marketing/components/guide/guide-article";
import { articleJsonLd } from "@/features/marketing/lib/article-schema";
import {
  GUIDE_INDEX,
  GUIDE_PATH,
  guideEyebrow,
  guideHref,
  guideNeighbours,
  type GuideChapter,
} from "@/features/marketing/lib/guide-nav";
import { GUIDE_SOURCES, type GuideSourceId } from "@/features/marketing/lib/guide-sources";
import { siteUrl } from "@/shared/lib/site-url";
import { Rise } from "@/shared/motion/rise";
import { JsonLd } from "@/shared/ui/json-ld";

// The frame of a chapter: header with byline, the text, the sources and the way to the next chapter.

function chapterJsonLd(chapter: GuideChapter) {
  const base = siteUrl();
  const path = guideHref(chapter.slug);
  return [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "PromptPrinter", item: base },
        { "@type": "ListItem", position: 2, name: GUIDE_INDEX.title, item: `${base}${GUIDE_PATH}` },
        { "@type": "ListItem", position: 3, name: chapter.title, item: `${base}${path}` },
      ],
    },
    articleJsonLd({
      type: "TechArticle",
      headline: chapter.title,
      description: chapter.summary,
      path,
      published: GUIDE_INDEX.published,
      updated: chapter.updated,
    }),
  ];
}

function Sources({ ids }: { ids: GuideSourceId[] }) {
  return (
    <section aria-labelledby="sources" className="mt-16 border-t border-border pt-8">
      {/* scroll-mt as for the headings in the text (globals.css, .guide-prose). */}
      <h2 id="sources" className="mb-3 scroll-mt-14 text-[17px] font-semibold text-foreground">
        Sources
      </h2>
      <p className="mb-4 text-[14px] text-tertiary">
        Official guides by the model providers. They change as models change, so check them for your model.
      </p>
      <ul className="space-y-2">
        {ids.map((id) => {
          const source = GUIDE_SOURCES[id];
          return (
            <li key={id} className="text-[15px] leading-[1.6]">
              <a
                href={source.url}
                rel="noopener"
                className="focus-glow inline-flex items-start gap-1.5 rounded-sm text-secondary underline underline-offset-2 transition-colors hover:text-foreground"
              >
                <ArrowUpRight aria-hidden className="mt-1 h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
                <span>
                  {source.publisher}: {source.title}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Neighbours({ slug }: { slug: string }) {
  const { prev, next } = guideNeighbours(slug);
  const previous = prev ? { href: guideHref(prev.slug), title: prev.title } : { href: GUIDE_PATH, title: "Start here" };

  return (
    <nav aria-label="More chapters" className="mt-10 grid gap-3 sm:grid-cols-2">
      <Link href={previous.href} className="card-surface focus-glow block p-4">
        <span className="flex items-center gap-1.5 text-[12px] text-tertiary">
          <ArrowLeft aria-hidden className="h-3.5 w-3.5" />
          Previous
        </span>
        <span className="mt-1 block text-[14.5px] font-medium text-foreground">{previous.title}</span>
      </Link>
      {next && (
        <Link href={guideHref(next.slug)} className="card-surface focus-glow block p-4 text-right">
          <span className="flex items-center justify-end gap-1.5 text-[12px] text-tertiary">
            Next
            <ArrowRight aria-hidden className="h-3.5 w-3.5" />
          </span>
          <span className="mt-1 block text-[14.5px] font-medium text-foreground">{next.title}</span>
        </Link>
      )}
    </nav>
  );
}

export function GuideChapterPage({
  chapter,
  intro,
  hideScene = false,
  children,
}: {
  chapter: GuideChapter;
  intro: string;
  /** The chapter shows its scene itself in a figure, the header then stays without an image: one Finn per screen. */
  hideScene?: boolean;
  children: ReactNode;
}) {
  const [breadcrumbs, article] = chapterJsonLd(chapter);

  return (
    <GuideArticle>
      <JsonLd data={breadcrumbs} />
      <JsonLd data={article} />
      <Rise>
        {/* On a phone the scene stands above the heading, from sm to its right. */}
        <header className="flex flex-col-reverse gap-4 sm:flex-row sm:justify-between">
          <div className="min-w-0">
            <p className="mb-4 font-mono text-[11px] uppercase tracking-[0.08em] text-accent-text">
              {guideEyebrow(chapter.slug)}
            </p>
            <h1 className="text-balance text-[34px] font-semibold leading-[1.1] tracking-[-0.03em] text-foreground md:text-[44px]">
              {chapter.title}
            </h1>
            <p className="mt-5 max-w-2xl text-[18px] leading-[1.65] text-secondary">{intro}</p>
            <Byline updated={chapter.updated} className="mt-5" />
          </div>
          {!hideScene && (
            <div className="flex shrink-0 items-start justify-center">
              <GuideScene art={chapter.art} size={160} priority className="w-40" />
            </div>
          )}
        </header>
      </Rise>
      <div className="guide-prose mt-10">{children}</div>
      <Sources ids={chapter.sources} />
      <Neighbours slug={chapter.slug} />
    </GuideArticle>
  );
}
