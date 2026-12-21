"use client";

import { Check, Copy } from "lucide-react";
import { useCopyToClipboard } from "@/shared/lib/use-copy-to-clipboard";

// A prompt to take along: heading, copy button, the text with wrapping instead of sideways scrolling (a prompt is running text).
// Needs the I18nProvider from app/(marketing)/prompt-engineering/layout.tsx because the copy hook takes its error message from the
// dictionary.
export function PromptBlock({ label, text }: { label: string; text: string }) {
  const { copied, failed, copy } = useCopyToClipboard();
  const status = copied ? "Copied" : failed ? "Select the text to copy it" : "Copy";

  return (
    <div className="mt-6 mb-6 overflow-hidden rounded-xl border border-border bg-surface-raised">
      <div className="flex items-center justify-between gap-3 border-b border-border bg-surface py-1.5 pl-4 pr-2">
        <p className="mb-0 min-w-0 font-mono text-[11px] uppercase tracking-[0.08em] text-tertiary">{label}</p>
        <button
          type="button"
          onClick={() => void copy(text, { quiet: true })}
          className="touch-hit-y focus-glow relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-[12.5px] font-medium text-secondary transition-colors hover:bg-surface-hover hover:text-foreground"
        >
          {copied ? <Check aria-hidden className="h-3.5 w-3.5" /> : <Copy aria-hidden className="h-3.5 w-3.5" />}
          <span aria-live="polite">{status}</span>
        </button>
      </div>
      <pre className="whitespace-pre-wrap break-words px-4 py-3.5 font-mono text-[13px] leading-[1.7] text-foreground/85">
        {text}
      </pre>
    </div>
  );
}
