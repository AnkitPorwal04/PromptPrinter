"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useActiveSection } from "@/features/marketing/hooks/use-active-section";
import type { GuideSection } from "@/features/marketing/lib/guide-nav";
import { cn } from "@/shared/lib/utils";

// A chapter's sections in the table of contents. For the open chapter they are ordinary jump links, with JavaScript the one being
// read is marked; for the others they lead to the other page.

const itemClass = (current: boolean) =>
  cn(
    "focus-glow -ml-px block rounded-sm border-l-2 py-1.5 pl-3 text-[13px] leading-snug transition-colors max-lg:py-2.5",
    current
      ? "border-accent font-medium text-foreground"
      : "border-transparent text-tertiary hover:border-border-strong hover:text-foreground"
  );

function List({ children }: { children: ReactNode }) {
  return <ul className="mb-1.5 mt-1 space-y-0.5 border-l border-border">{children}</ul>;
}

/** The open chapter's sections. */
export function GuideSectionLinks({ sections }: { sections: GuideSection[] }) {
  const active = useActiveSection(sections.map((section) => section.id));

  return (
    <List>
      {sections.map((section) => (
        <li key={section.id}>
          <a
            href={`#${section.id}`}
            aria-current={section.id === active ? "location" : undefined}
            className={itemClass(section.id === active)}
          >
            {section.title}
          </a>
        </li>
      ))}
    </List>
  );
}

/** Die Abschnitte eines anderen Kapitels. */
export function GuideSectionList({ sections, chapterHref }: { sections: GuideSection[]; chapterHref: string }) {
  return (
    <List>
      {sections.map((section) => (
        <li key={section.id}>
          <Link href={`${chapterHref}#${section.id}`} className={itemClass(false)}>
            {section.title}
          </Link>
        </li>
      ))}
    </List>
  );
}
