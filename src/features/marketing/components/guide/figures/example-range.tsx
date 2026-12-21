import { Figure } from "@/features/marketing/components/guide/guide-blocks";

// A set of examples covers different cases, not the same one three times.

const CASES = [
  { kind: "Typical", input: "When does the shop open on Saturdays?", label: "question" },
  { kind: "Messy", input: "love the new packaging!!", label: "praise" },
  { kind: "Tricky", input: "Great service, but why was I charged twice?", label: "complaint" },
];

export function ExampleRange() {
  return (
    <Figure caption="The tricky case teaches a rule: a problem outranks praise.">
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-3">
        {CASES.map((example) => (
          <li key={example.kind} className="card-surface m-0 flex flex-col p-4">
            <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.08em] text-accent-text">{example.kind}</p>
            <p className="mb-3 flex-1 text-[13.5px] leading-[1.55] text-foreground">“{example.input}”</p>
            <p className="mb-0 w-fit rounded-full border border-border bg-surface px-3 py-0.5 font-mono text-[12px] text-secondary">
              <span className="sr-only">Label: </span>
              {example.label}
            </p>
          </li>
        ))}
      </ul>
    </Figure>
  );
}
