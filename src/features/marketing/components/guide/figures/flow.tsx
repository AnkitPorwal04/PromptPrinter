import { Fragment } from "react";
import { ArrowRight } from "lucide-react";
import { Figure } from "@/features/marketing/components/guide/guide-blocks";
import { cn } from "@/shared/lib/utils";

// A sequence of stations with arrows between: stacked on a phone, side by side from `sm`. The basis of most of the guide's flow
// figures.

export type FlowStep = {
  name: string;
  text: string;
  /** What happens on the way to the next station; stands at the arrow. */
  then?: string;
  /** The station in question is highlighted. */
  focus?: boolean;
};

export function Flow({ steps, caption }: { steps: FlowStep[]; caption: string }) {
  return (
    <Figure caption={caption}>
      <ol className="m-0 flex list-none flex-col items-stretch gap-2 p-0 sm:flex-row">
        {steps.map((step, index) => (
          <Fragment key={step.name}>
            <li
              className={cn(
                "m-0 flex-1 rounded-xl border p-4",
                step.focus ? "border-accent bg-accent-subtle" : "border-border bg-surface-raised"
              )}
            >
              <p className="mb-1.5 text-[14px] font-semibold text-foreground">{step.name}</p>
              <p className="mb-0 text-[13px] leading-[1.55] text-secondary">{step.text}</p>
            </li>
            {index < steps.length - 1 && (
              <li aria-hidden className="m-0 flex shrink-0 items-center justify-center gap-1.5 text-tertiary sm:flex-col">
                <ArrowRight className="size-5 rotate-90 text-accent-text sm:rotate-0" strokeWidth={1.8} />
                {step.then && <span className="text-center text-[11px] leading-tight">{step.then}</span>}
              </li>
            )}
          </Fragment>
        ))}
      </ol>
    </Figure>
  );
}
