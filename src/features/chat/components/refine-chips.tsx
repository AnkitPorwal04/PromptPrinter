"use client";

import { TapChip } from "@/features/chat/components/tap-chips";
import { useT } from "@/shared/i18n/provider";

// "Refine by tap" under the newest finished prompt (#245). Every tap is an ordinary chat turn with a prepared message in the
// interface language: it stands in the history, counts like a typed message, and Finn answers with the complete new prompt (system
// prompt). "Other" sends nothing, it only puts the cursor in the input.
export function RefineChips({
  onRefine,
  onOther,
}: {
  onRefine: (message: string) => void;
  onOther: () => void;
}) {
  const t = useT();
  const r = t.chat.refine;
  return (
    <div role="group" aria-label={r.label} className="border-t border-border px-3 py-3 md:px-6">
      <div className="flex flex-wrap gap-2">
        <TapChip onClick={() => onRefine(r.shorterMsg)}>{r.shorter}</TapChip>
        <TapChip onClick={() => onRefine(r.longerMsg)}>{r.longer}</TapChip>
        <TapChip onClick={() => onRefine(r.formalMsg)}>{r.formal}</TapChip>
        <TapChip onClick={() => onRefine(r.casualMsg)}>{r.casual}</TapChip>
        <TapChip onClick={() => onRefine(r.englishMsg)}>{r.english}</TapChip>
        <TapChip onClick={onOther}>{r.other}</TapChip>
      </div>
    </div>
  );
}
