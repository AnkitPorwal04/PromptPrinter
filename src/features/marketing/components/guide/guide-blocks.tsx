import type { ReactNode } from "react";
import { ArrowUpRight, Check, ChevronDown } from "lucide-react";
import { guideSection, type GuideChapter } from "@/features/marketing/lib/guide-nav";
import { GUIDE_SOURCES, type GuideSourceId } from "@/features/marketing/lib/guide-sources";
import { Mascot } from "@/shared/brand/mascot";
import type { MascotState } from "@/shared/brand/mascot-states";

// The building blocks of a chapter of the prompting guide. Running text (p, ul, ol, h3) is styled by `.guide-prose` in globals.css;
// the blocks here bring their own classes, they sit in the utility layer and win.

/** A section: title and id come from guide-nav.ts so the table of contents and the page don't drift apart. */
export function Section({ chapter, id, children }: { chapter: GuideChapter; id: string; children: ReactNode }) {
  const section = guideSection(chapter, id);
  return (
    <section aria-labelledby={section.id}>
      <h2 id={section.id}>
        <a href={`#${section.id}`} className="group text-foreground no-underline">
          {section.title}
          <span aria-hidden className="pl-3 text-tertiary opacity-0 transition-opacity group-hover:opacity-100">
            #
          </span>
        </a>
      </h2>
      {children}
    </section>
  );
}

/** The source of a statement: a small link to the provider's guide. */
export function Cite({ id }: { id: GuideSourceId }) {
  const source = GUIDE_SOURCES[id];
  return (
    <a
      href={source.url}
      rel="noopener"
      title={`${source.publisher}: ${source.title}`}
      className="focus-glow ml-0.5 inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-border bg-surface-raised px-2 py-px text-[11.5px] font-medium text-secondary no-underline transition-colors hover:border-border-strong hover:text-foreground"
    >
      {source.publisher}
      <ArrowUpRight aria-hidden className="h-3 w-3" strokeWidth={1.8} />
    </a>
  );
}

/** A note from Finn, with the expression that fits the content. */
export function FinnNote({ state, title, children }: { state: MascotState; title: string; children: ReactNode }) {
  return (
    <div role="note" className="mt-8 mb-8 flex gap-4 rounded-2xl border border-border bg-accent-subtle p-4">
      <Mascot state={state} size={64} className="h-14 w-14 shrink-0" />
      <div className="min-w-0 text-[14px] leading-[1.65] text-secondary">
        <p className="mb-1 font-semibold text-foreground">{title}</p>
        {children}
      </div>
    </div>
  );
}

export function Checklist({ items }: { items: ReactNode[] }) {
  return (
    <ul className="my-5 list-none space-y-2.5 pl-0">
      {items.map((item, index) => (
        <li key={index} className="flex gap-3">
          <span
            aria-hidden
            className="mt-1 flex size-5 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface-raised"
          >
            <Check className="h-3.5 w-3.5 text-accent-text" strokeWidth={2.2} />
          </span>
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ul>
  );
}

/** An exercise: the task open, the help to compare behind a click (native <details>, without JavaScript). */
export function Exercise({ title, answerLabel, answer, children }: { title: string; answerLabel: string; answer: ReactNode; children: ReactNode }) {
  return (
    <div className="card-surface mt-6 mb-6 p-5">
      <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.08em] text-accent-text">Exercise</p>
      <p className="mb-2 text-[16px] font-semibold text-foreground">{title}</p>
      {children}
      <details className="group mt-3 border-t border-border pt-3">
        <summary className="focus-glow flex py-2 cursor-pointer list-none items-center gap-2 rounded-sm text-[14px] font-medium text-accent-text marker:hidden">
          <ChevronDown aria-hidden className="h-4 w-4 transition-transform group-open:rotate-180" strokeWidth={1.8} />
          {answerLabel}
        </summary>
        <div className="pt-3">{answer}</div>
      </details>
    </div>
  );
}

/** A figure with caption. */
export function Figure({ caption, children }: { caption: ReactNode; children: ReactNode }) {
  return (
    <figure className="mt-8 mb-8">
      {children}
      <figcaption className="mt-4 text-center text-[13px] leading-[1.6] text-tertiary">{caption}</figcaption>
    </figure>
  );
}
