"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { risksBeforeWriting, type ShareStatus } from "@/shared/lib/prompt-share-status";
import { useT } from "@/shared/i18n/provider";
import { PublicRiskAlert } from "@/features/prompts/components/public-risk-alert";
import { isConfirmKey } from "@/shared/lib/confirm-key";

/** This long a title may become, in the field and when saving. */
const TITLE_MAX = 80;

/**
 * The field for renaming a saved prompt on the card. The page under the link (/shared/<token>) shows the title as a heading: if the
 * prompt may be shared (shared, state unknown or still on the way), a new title with a key or personal details asks beforehand, as
 * when editing. Enter and the tick only ask, only the "Rename anyway" button takes such a title; whoever keeps typing is asked
 * again. A surely private prompt gets any title without a question. Writing happens in the card (`onRename`), the field closes at once.
 */
export function PromptRenameField({
  current,
  value,
  share,
  onChange,
  onRename,
  onCancel,
}: {
  /** The title the prompt has now: the same again is no renaming. */
  current: string;
  value: string;
  /** The share state from the card (features/prompts/hooks/use-share-status.ts). */
  share: ShareStatus;
  onChange: (value: string) => void;
  /** Gets the trimmed title, only once it is checked or the confirmation is confirmed. */
  onRename: (title: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);

  const next = value.trim().slice(0, TITLE_MAX);
  // While the confirmation stands, "anyway" applies only to what it shows: if the prompt is reported as private meanwhile, it
  // disappears, and the tick renames again without a question.
  const risks = confirming ? risksBeforeWriting(share, next) : [];

  function submit(confirmed: boolean) {
    if (!next || next === current) {
      onCancel();
      return;
    }
    if (!confirmed && risksBeforeWriting(share, next).length > 0) {
      setConfirming(true);
      return;
    }
    onRename(next);
  }

  const iconButton =
    "touch-hit-y relative flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground";

  return (
    <div className="px-3 py-2.5">
      <div className="flex items-center gap-1.5">
        <input
          autoFocus
          value={value}
          maxLength={TITLE_MAX}
          aria-label={t.prompts.newNameLabel}
          onChange={(e) => {
            onChange(e.target.value);
            setConfirming(false);
          }}
          onKeyDown={(e) => {
            if (isConfirmKey(e)) {
              e.preventDefault();
              submit(false);
            } else if (e.key === "Escape") {
              onCancel();
            }
          }}
          className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 text-[13.5px] text-foreground transition-colors focus:border-ring focus:outline-hidden focus:ring-2 focus:ring-ring/20"
        />
        {/* No loading state: renaming closes the field on click and sets the title at once, no window of time remains a button would have to wait out. While the confirmation stands, only its button takes over. */}
        {risks.length === 0 && (
          <button type="button" onClick={() => submit(false)} aria-label={t.prompts.saveName} className={iconButton}>
            <Check className="h-3.5 w-3.5" />
          </button>
        )}
        <button type="button" onClick={onCancel} aria-label={t.prompts.cancelRename} className={iconButton}>
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {risks.length > 0 && (
        <div className="mt-2 space-y-2">
          <PublicRiskAlert risks={risks} />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => submit(true)}
              className="touch-hit-y relative rounded-md bg-accent-subtle px-2.5 py-1 text-[12.5px] font-medium text-accent-text transition-colors hover:bg-accent/15"
            >
              {t.prompts.renameAnyway}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
