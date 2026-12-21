import { Figure } from "@/features/marketing/components/guide/guide-blocks";

// A prompt split into its parts. The parts are numbered and named, so they don't differ by colour alone. The composed text is in the
// chapter for copying (ANATOMY_PROMPT).

const PARTS = [
  { name: "Role", hint: "sets the voice", text: "You are a friendly organiser who writes short, clear notices." },
  { name: "Task", hint: "what to produce", text: "Write a notice inviting my neighbours to a courtyard clean-up." },
  {
    name: "Context",
    hint: "what only you know",
    text: "Our building has about twenty flats. We meet on [date] at [time]. Gloves and bags are provided.",
  },
  {
    name: "Limits",
    hint: "what to do and avoid",
    text: "At most 120 words. Warm, without guilt-tripping. Don't add details I haven't given you.",
  },
  { name: "Format", hint: "the shape of the answer", text: "A headline, three short paragraphs, then how to sign up by [date]." },
];

export const ANATOMY_PROMPT = PARTS.map((part) => part.text).join("\n");

export function PromptAnatomy() {
  return (
    <Figure caption="One prompt, five parts.">
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {PARTS.map((part, index) => (
          <li key={part.name} className="m-0 flex flex-col gap-2 sm:flex-row">
            <div className="flex w-40 shrink-0 items-center gap-2.5">
              <span
                aria-hidden
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-[13px] font-semibold text-accent-foreground"
              >
                {index + 1}
              </span>
              <span className="leading-tight">
                <span className="block text-[14px] font-semibold text-foreground">{part.name}</span>
                <span className="block text-[12px] text-tertiary">{part.hint}</span>
              </span>
            </div>
            <p className="mb-0 flex-1 rounded-lg border-l-2 border-accent bg-surface-raised px-3.5 py-2.5 font-mono text-[12.5px] leading-[1.6] text-foreground/85">
              {part.text}
            </p>
          </li>
        ))}
      </ol>
    </Figure>
  );
}
