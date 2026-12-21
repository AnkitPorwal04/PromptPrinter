import { ArrowRight } from "lucide-react";
import { Figure } from "@/features/marketing/components/guide/guide-blocks";

// What is missing in the prompt, the model fills in itself. The guesses are an example, not a measurement, as the caption says too.

const GAPS = [
  { question: "Who is it for?", guess: "Some general business contact" },
  { question: "What happened?", guess: "An unexplained “unexpected issue”" },
  { question: "How should it sound?", guess: "Polite and formal" },
  { question: "What happens next?", guess: "Whatever seems usual" },
];

export function GapFill() {
  return (
    <Figure caption="An illustration: where you leave a gap, a model reaches for an ordinary answer. Yours may guess differently.">
      <div className="rounded-2xl border border-border bg-surface p-4">
        <p className="mb-4 rounded-lg border border-accent bg-surface-raised px-4 py-3 font-mono text-[13px] text-foreground">
          Write an email about the delay.
        </p>
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {GAPS.map((gap) => (
            <li key={gap.question} className="m-0 flex flex-col gap-1.5 sm:flex-row sm:items-center">
              <span className="flex-1 text-[13.5px] font-medium text-foreground">{gap.question}</span>
              <ArrowRight aria-hidden className="h-4 w-4 rotate-90 text-accent-text sm:rotate-0" strokeWidth={1.8} />
              <span className="flex-1 rounded-lg border border-dashed border-border-strong px-3 py-1.5 text-[13px] text-secondary">
                <span className="sr-only">The model assumes: </span>
                {gap.guess}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Figure>
  );
}
