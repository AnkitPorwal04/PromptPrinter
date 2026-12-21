import { FileText } from "lucide-react";
import { Figure } from "@/features/marketing/components/guide/guide-blocks";

// The structure of a long prompt from top to bottom: material first, then the instructions, the question at the end.

const DOCUMENTS = ['<document name="offer-a">', '<document name="offer-b">', '<document name="minutes">'];

export function LongLayout() {
  return (
    <Figure caption="Long material at the top, your question at the very end.">
      <ol className="mx-auto my-0 flex max-w-xl list-none flex-col gap-2 p-0">
        <li className="m-0 rounded-xl border border-border bg-surface p-4">
          <p className="mb-2.5 text-[13px] font-semibold text-foreground">1 · Documents</p>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {DOCUMENTS.map((tag) => (
              <li
                key={tag}
                className="m-0 flex items-center gap-2.5 rounded-lg border border-border bg-surface-raised px-3 py-3 font-mono text-[12px] text-secondary"
              >
                <FileText aria-hidden className="h-4 w-4 shrink-0 text-accent-text" strokeWidth={1.8} />
                <span className="min-w-0 break-all">{tag} …</span>
              </li>
            ))}
          </ul>
        </li>
        <li className="m-0 rounded-xl border border-border bg-surface-raised px-4 py-3">
          <p className="mb-1 text-[13px] font-semibold text-foreground">2 · Instructions</p>
          <p className="mb-0 text-[13px] text-secondary">How to work with them: limits, format, what to quote.</p>
        </li>
        <li className="m-0 rounded-xl border border-accent bg-accent-subtle px-4 py-3">
          <p className="mb-1 text-[13px] font-semibold text-foreground">3 · Your question</p>
          <p className="mb-0 font-mono text-[12.5px] text-secondary">Based on the documents above, which offer …?</p>
        </li>
      </ol>
    </Figure>
  );
}
