import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { GuideSectionLinks, GuideSectionList } from "@/features/marketing/components/guide/guide-section-links";
import { GUIDE_PARTS, GUIDE_PATH, guideHref, type GuideChapter } from "@/features/marketing/lib/guide-nav";
import { cn } from "@/shared/lib/utils";

// The guide's table of contents: all parts and chapters. Each chapter has an arrow that unfolds its sections, the open one stands
// unfolded. A native <details> per chapter so it works without JavaScript too; the title stays a link of its own next to the arrow
// (no link inside a <summary>). The same list stands in the sidebar (from lg) and in the collapsible bar on a phone.

function ChapterItem({ chapter, number, current }: { chapter: GuideChapter; number: number; current: boolean }) {
  return (
    <li className="relative">
      <Link
        href={guideHref(chapter.slug)}
        aria-current={current ? "page" : undefined}
        className={cn(
          "focus-glow flex items-baseline gap-2.5 rounded-md py-1.5 pl-2 pr-9 text-[14px] leading-snug transition-colors max-lg:py-3",
          current ? "bg-accent-subtle font-medium text-foreground" : "text-secondary hover:bg-surface hover:text-foreground"
        )}
      >
        <span aria-hidden className="w-4 shrink-0 font-mono text-[11px] tabular-nums text-tertiary">
          {number}
        </span>
        <span className="min-w-0 flex-1">{chapter.title}</span>
      </Link>
      <details open={current} className="group/chapter">
        {/* Top right in the title's row; on touch with a 44 px hit area (globals.css). */}
        <summary
          aria-label={`Sections of ${chapter.title}`}
          className="touch-hit focus-glow absolute right-0 top-0 flex h-8 w-9 cursor-pointer list-none items-center justify-center rounded-md text-tertiary transition-colors hover:bg-surface-hover hover:text-foreground marker:hidden max-lg:h-11"
        >
          <ChevronRight aria-hidden className="h-4 w-4 transition-transform group-open/chapter:rotate-90" strokeWidth={1.8} />
        </summary>
        <div className="pl-4">
          {current ? (
            <GuideSectionLinks sections={chapter.sections} />
          ) : (
            <GuideSectionList sections={chapter.sections} chapterHref={guideHref(chapter.slug)} />
          )}
        </div>
      </details>
    </li>
  );
}

export function GuideContents({ slug }: { slug?: string }) {
  return (
    <nav aria-label="Prompting guide">
      <Link
        href={GUIDE_PATH}
        aria-current={slug ? undefined : "page"}
        className={cn(
          "focus-glow mb-5 block rounded-md px-2 py-1.5 text-[14px] transition-colors max-lg:py-3",
          slug ? "text-secondary hover:bg-surface hover:text-foreground" : "bg-accent-subtle font-medium text-foreground"
        )}
      >
        Start here
      </Link>
      <ul className="space-y-5">
        {GUIDE_PARTS.map((part, partIndex) => {
          const before = GUIDE_PARTS.slice(0, partIndex).reduce((sum, p) => sum + p.chapters.length, 0);
          return (
            <li key={part.title}>
              <p className="mb-1.5 px-2 font-mono text-[11px] uppercase tracking-[0.08em] text-tertiary">{part.title}</p>
              <ul className="space-y-0.5">
                {part.chapters.map((chapter, index) => (
                  <ChapterItem
                    key={chapter.slug}
                    chapter={chapter}
                    number={before + index + 1}
                    current={chapter.slug === slug}
                  />
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
