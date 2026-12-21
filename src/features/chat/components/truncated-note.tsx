"use client";

import { Scissors } from "lucide-react";
import { useT } from "@/shared/i18n/provider";
import { cn } from "@/shared/lib/utils";

/**
 * The notice on a reply that is not complete (`done.truncated`). `advice`: on the newest reply, where it also says what helps.
 * Older ones can't be regenerated.
 */
export function TruncatedNote({ advice = false, className }: { advice?: boolean; className?: string }) {
  const t = useT();
  return (
    <p
      data-testid="truncated-note"
      className={cn("flex items-start gap-2 border-warning/30 bg-warning/10 text-[12.5px] text-warning", className)}
    >
      <Scissors className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
      <span>
        {t.chat.truncated}
        {advice && ` ${t.chat.truncatedAdvice}`}
      </span>
    </p>
  );
}
