"use client";

import { useRef, type ReactNode } from "react";
import { ChevronDown, ListTree } from "lucide-react";

// The "Contents" bar on phone and tablet: a native <details> that also opens without JavaScript. With JavaScript it closes as soon
// as a link in it is chosen (otherwise the list would lie over the section jumped to), and on Escape.
export function GuideMobileContents({ current, children }: { current: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);

  const close = () => {
    if (ref.current) ref.current.open = false;
  };

  return (
    // The site's header lies above it (fixed, 64 px) and its water edge hangs 18 px lower: the bar starts directly below the bar and
    // leaves room at the top for this edge.
    <div className="sticky top-16 z-30 border-b border-border bg-background pt-[18px] lg:hidden">
      <details
        ref={ref}
        className="group"
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("a")) close();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            close();
            ref.current?.querySelector("summary")?.focus();
          }
        }}
      >
        <summary className="focus-glow container-x flex min-h-11 cursor-pointer list-none items-center gap-2.5 pb-1 text-[14px] marker:hidden">
          <ListTree aria-hidden className="h-4 w-4 shrink-0 text-accent-text" strokeWidth={1.8} />
          <span className="font-medium text-foreground">Contents</span>
          <span className="min-w-0 flex-1 truncate text-tertiary">{current}</span>
          <ChevronDown
            aria-hidden
            className="h-4 w-4 shrink-0 text-tertiary transition-transform group-open:rotate-180"
            strokeWidth={1.8}
          />
        </summary>
        <div className="container-x relative max-h-[calc(100dvh-8rem)] overflow-y-auto border-t border-border py-4">
          {children}
        </div>
      </details>
    </div>
  );
}
