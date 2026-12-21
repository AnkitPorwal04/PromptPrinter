"use client";

import { TriangleAlert } from "lucide-react";
import type { PromptRisk } from "@/shared/lib/prompt-check";
import { riskSummary } from "@/shared/lib/prompt-share-status";
import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/i18n/provider";

/**
 * The confirmation before a new text that may be public under a link: what the check found in keys and personal details. Stands on
 * the card when editing and restoring; the button beside it is then "anyway".
 */
export function PublicRiskAlert({ risks, className }: { risks: PromptRisk[]; className?: string }) {
  const t = useT();
  if (risks.length === 0) return null;
  return (
    <p role="alert" className={cn("flex gap-2 rounded-md bg-warning/10 px-3 py-2 text-[12.5px] text-foreground", className)}>
      <TriangleAlert aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
      <span>
        {t.share.riskIntro} {riskSummary(risks, t.chat.promptCheck)}
      </span>
    </p>
  );
}
