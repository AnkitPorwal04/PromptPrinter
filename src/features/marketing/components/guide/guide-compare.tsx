import type { ReactNode } from "react";
import { Check, X } from "lucide-react";
import { Cite } from "@/features/marketing/components/guide/guide-blocks";
import { GUIDE_SOURCES, type GuideSourceId } from "@/features/marketing/lib/guide-sources";
import { cn } from "@/shared/lib/utils";

// Comparisons in a chapter: a weak and a better prompt side by side, and what the providers each advise.

function PromptCard({ good, text }: { good: boolean; text: string }) {
  const Icon = good ? Check : X;
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col rounded-xl border bg-surface-raised",
        good ? "border-accent" : "border-border"
      )}
    >
      <p
        className={cn(
          "mb-0 flex items-center gap-2 border-b px-4 py-2 text-[12px] font-semibold uppercase tracking-[0.08em]",
          good ? "border-accent bg-accent-subtle text-accent-text" : "border-border bg-surface text-tertiary"
        )}
      >
        <Icon aria-hidden className="h-3.5 w-3.5" strokeWidth={2.2} />
        {good ? "Better" : "Weak"}
      </p>
      <p className="mb-0 whitespace-pre-wrap break-words px-4 py-3 font-mono text-[12.5px] leading-[1.65] text-foreground/85">
        {text}
      </p>
    </div>
  );
}

/** The same wish once short and once so that a model can fulfil it, with the reason below. */
export function BeforeAfter({ weak, better, why }: { weak: string; better: string; why?: ReactNode }) {
  return (
    <div className="mt-6 mb-6">
      <div className="grid gap-3 md:grid-cols-2">
        <PromptCard good={false} text={weak} />
        <PromptCard good text={better} />
      </div>
      {why && <p className="mb-0 mt-3 text-[14px] leading-[1.65] text-secondary">{why}</p>}
    </div>
  );
}

/** What each provider advises, side by side: where they differ, one sees it. */
export function VendorViews({ views }: { views: { source: GuideSourceId; advice: string }[] }) {
  return (
    <ul className="mt-6 mb-6 grid list-none gap-3 p-0 sm:grid-cols-3">
      {views.map((view) => (
        <li key={view.source} className="card-surface m-0 flex flex-col gap-2 p-4">
          <p className="mb-0 text-[14px] font-semibold text-foreground">{GUIDE_SOURCES[view.source].publisher}</p>
          <p className="mb-0 flex-1 text-[13.5px] leading-[1.6] text-secondary">{view.advice}</p>
          <p className="mb-0">
            <Cite id={view.source} />
          </p>
        </li>
      ))}
    </ul>
  );
}
