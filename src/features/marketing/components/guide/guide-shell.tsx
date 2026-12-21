"use client";

import { useState, type ReactNode } from "react";
import { useSelectedLayoutSegment } from "next/navigation";
import { GuideContents } from "@/features/marketing/components/guide/guide-contents";
import { GuideMobileContents } from "@/features/marketing/components/guide/guide-mobile-contents";
import { GuideSidebar } from "@/features/marketing/components/guide/guide-sidebar";
import { guideChapterBySlug } from "@/features/marketing/lib/guide-nav";
import { cn } from "@/shared/lib/utils";

// The prompting guide's shell, rendered by the layout: on a phone the "Contents" bar under the site's header, from `lg` the sidebar
// at the left window edge, to its right the page (GuideArticle). It reads the open chapter from the address. Because the layout
// stays when switching between chapters, the sidebar keeps its scroll position and stays collapsed without anything being stored.
export function GuideShell({ children }: { children: ReactNode }) {
  const slug = useSelectedLayoutSegment() ?? undefined;
  const [open, setOpen] = useState(true);
  const current = (slug && guideChapterBySlug(slug)?.title) || "Start here";

  return (
    <div className="pt-16 lg:pt-0">
      {/* New element per chapter: the bar is then closed again, also after "Back" in the browser. */}
      <GuideMobileContents key={slug ?? "start"} current={current}>
        <GuideContents slug={slug} />
      </GuideMobileContents>
      <div className="lg:flex">
        <GuideSidebar slug={slug} open={open} onToggle={() => setOpen((value) => !value)} />
        {/* From 1536 px almost as much space stays free on the right as the sidebar takes on the left: the text then stands centred in the window. */}
        <div className={cn("min-w-0 flex-1", open ? "2xl:pr-72" : "2xl:pr-14")}>{children}</div>
      </div>
    </div>
  );
}
