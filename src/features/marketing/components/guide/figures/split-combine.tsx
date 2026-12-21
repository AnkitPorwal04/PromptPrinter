import { ArrowDown } from "lucide-react";
import { Figure } from "@/features/marketing/components/guide/guide-blocks";

// Split and combine: every part gets the same instruction, a final prompt merges the answers.

const PARTS = ["Chapter 1", "Chapter 2", "Chapter 3"];

function Step({ label }: { label: string }) {
  return (
    <p className="mb-0 flex items-center justify-center gap-2 py-1.5 text-[11px] text-tertiary">
      <ArrowDown aria-hidden className="h-4 w-4 text-accent-text" strokeWidth={1.8} />
      {label}
    </p>
  );
}

export function SplitCombine() {
  return (
    <Figure caption="Same instruction for every part, one more prompt to put the answers together.">
      <div className="mx-auto max-w-xl text-center">
        <p className="mb-0 rounded-xl border border-border bg-surface-raised px-4 py-3 text-[14px] font-semibold text-foreground">
          The whole report
        </p>
        <Step label="split" />
        <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-3">
          {PARTS.map((part) => (
            <li key={part} className="m-0 rounded-xl border border-border bg-surface px-3 py-3">
              <p className="mb-1 text-[13.5px] font-semibold text-foreground">{part}</p>
              <p className="mb-0 text-[12.5px] text-secondary">Summarise in three bullets</p>
            </li>
          ))}
        </ul>
        <Step label="combine" />
        <p className="mb-0 rounded-xl border border-accent bg-accent-subtle px-4 py-3 text-[14px] font-semibold text-foreground">
          One summary from the nine bullets
        </p>
      </div>
    </Figure>
  );
}
