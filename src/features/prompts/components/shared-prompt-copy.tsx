"use client";

import { Check, Copy } from "lucide-react";
import { useCopyToClipboard } from "@/shared/lib/use-copy-to-clipboard";

// The copy button of the public page /shared/<token>. English like all public pages; the page itself stays a server component, only
// this button runs in the browser. Without a toast the failure stands next to the button.

export function SharedPromptCopy({ content }: { content: string }) {
  const { copied, failed, copy } = useCopyToClipboard();
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
      <p role="status" className={failed ? "text-[13px] text-destructive" : "sr-only"}>
        {failed ? "Copying didn't work. Select the prompt above and copy it yourself (Ctrl+C or ⌘C)." : ""}
      </p>
      <button
        type="button"
        onClick={() => void copy(content)}
        className="focus-glow inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent-subtle px-3.5 text-[14px] font-medium text-accent-text transition-colors hover:bg-accent/25"
      >
        {copied ? <Check className="h-4 w-4 text-success" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
        {copied ? "Copied" : "Copy prompt"}
      </button>
    </div>
  );
}
