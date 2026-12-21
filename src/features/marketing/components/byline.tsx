import Link from "next/link";
import { AUTHOR_PATH, formatLongDate } from "@/features/marketing/lib/article-schema";
import { LEGAL } from "@/shared/lib/legal";
import { cn } from "@/shared/lib/utils";

/**
 * Byline under the page header: who wrote the text and from when it is.
 *
 * The name links to /about, the one page where the person behind PromptPrinter introduces themselves. The date is a real `<time>`,
 * the same value stands as `dateModified` in the page's JSON-LD (article-schema.ts).
 */
export function Byline({ updated, className }: { updated: string; className?: string }) {
  return (
    <p className={cn("text-[13px] leading-[1.6] text-tertiary", className)}>
      By{" "}
      <Link
        href={AUTHOR_PATH}
        rel="author"
        className="text-secondary underline underline-offset-2 transition-colors hover:text-foreground"
      >
        {LEGAL.operator}
      </Link>
      <span aria-hidden> · </span>
      Updated <time dateTime={updated}>{formatLongDate(updated)}</time>
    </p>
  );
}
