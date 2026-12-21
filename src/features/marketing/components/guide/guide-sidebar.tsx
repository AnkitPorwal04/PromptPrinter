"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { GuideContents } from "@/features/marketing/components/guide/guide-contents";
import { cn } from "@/shared/lib/utils";

const PANEL_ID = "guide-sidebar-panel";
const noUpdates = () => () => {};

/** Make the open chapter visible in the sidebar. Only the sidebar scrolls, never the page. */
export function revealCurrent(panel: HTMLElement | null) {
  const item = panel?.querySelector('a[aria-current="page"]')?.closest("li");
  if (!panel || !item) return;
  const frame = panel.getBoundingClientRect();
  const box = item.getBoundingClientRect();
  const below = box.bottom - frame.bottom;
  // If the chapter with its sections doesn't fit in the sidebar, its title wins at the top.
  if (below > 0) panel.scrollTop += Math.min(below, box.top - frame.top);
  else if (box.top < frame.top) panel.scrollTop -= frame.top - box.top;
}

// The sidebar from `lg`: at the left window edge, under the site's header, with its own scroll position. The button at the top
// collapses it into a narrow strip. The choice lives only in the page's memory (no cookie, no localStorage). Without JavaScript the
// sidebar is open.
export function GuideSidebar({ slug, open, onToggle }: { slug?: string; open: boolean; onToggle: () => void }) {
  // Without JavaScript the button switches nothing: it appears only once the browser has taken over the page.
  const ready = useSyncExternalStore(noUpdates, () => true, () => false);
  const panel = useRef<HTMLDivElement>(null);
  const Icon = open ? PanelLeftClose : PanelLeftOpen;

  useEffect(() => {
    if (open) revealCurrent(panel.current);
  }, [slug, open]);

  return (
    <aside
      aria-label="Guide contents"
      className={cn(
        // pt-6 at the head of the sidebar: the water edge hangs 18 px over its upper edge.
        "sticky top-16 hidden h-[calc(100dvh-4rem)] shrink-0 flex-col self-start border-r border-border lg:flex",
        open ? "w-64 xl:w-80" : "w-14"
      )}
    >
      <div className={cn("pb-3 pt-6", open ? "px-3" : "px-2.5")}>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={PANEL_ID}
          title={open ? "Hide contents" : "Show contents"}
          className={cn(
            "touch-hit-y focus-glow relative flex h-9 items-center rounded-lg border border-border bg-surface-raised text-[13.5px] font-medium text-foreground transition-colors hover:border-border-strong",
            open ? "w-full justify-between px-3" : "w-9 justify-center",
            !ready && "invisible"
          )}
        >
          <span className={open ? undefined : "sr-only"}>Contents</span>
          <Icon aria-hidden className="h-4 w-4 shrink-0 text-accent-text" strokeWidth={1.8} />
        </button>
      </div>
      <div id={PANEL_ID} ref={panel} hidden={!open} className="min-h-0 flex-1 overflow-y-auto px-3 pb-8">
        <GuideContents slug={slug} />
      </div>
    </aside>
  );
}
