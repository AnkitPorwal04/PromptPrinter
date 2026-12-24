"use client";

import type { Ref } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/shared/lib/utils";

// Heading wraps the button (the WAI accordion pattern), not the other way round: a heading inside a <button> is invalid HTML and
// loses its role for screen readers.
export function PromptTitle({
  as: As,
  title,
  open,
  panelId,
  onToggle,
  ref,
}: {
  as: "h2" | "h3";
  title: string;
  open: boolean;
  panelId: string;
  onToggle: () => void;
  ref: Ref<HTMLButtonElement>;
}) {
  return (
    <As>
      <button
        ref={ref}
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full min-w-0 scroll-mt-20 items-center gap-2.5 px-4 py-3 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50"
      >
        <ChevronRight
          className={cn(
            "h-4 w-4 shrink-0 text-tertiary transition-transform duration-150",
            open && "rotate-90"
          )}
          strokeWidth={2}
        />
        <span className="truncate text-[14px] font-medium text-foreground">
          {title}
        </span>
      </button>
    </As>
  );
}
