"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/shared/supabase/client";
import { writeSavedPrompt } from "@/shared/lib/saved-prompt-write";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { useToast } from "@/shared/ui/toast";
import { MAX_ASSISTANT_MESSAGE_CHARS } from "@/shared/lib/chat-limits";
import { risksBeforeWriting, type ShareStatus } from "@/shared/lib/prompt-share-status";
import { fmt } from "@/shared/i18n/format";
import { useT } from "@/shared/i18n/provider";
import { PublicRiskAlert } from "@/features/prompts/components/public-risk-alert";
import { writeFailureToast } from "@/features/prompts/lib/write-failure";

/**
 * Change the text of a saved prompt on the card. Only the text in `outputs` is saved, the title stays; the database creates the next
 * version from it (migration 0061). The limit in the field is that of a reply in the chat, as much as saving from the chat can take
 * over anyway. If the text was changed elsewhere meanwhile (shared/lib/saved-prompt-write.ts), saving writes nothing and leaves the
 * draft standing. If the prompt is shared, a hint says the change stands immediately under the link. If it may be shared (shared,
 * state unknown or still on the way), the check for keys and personal details asks before saving. Escape closes without a change
 * at once and otherwise asks whether the changes are to be discarded.
 */
export function PromptTextEditor({
  promptId,
  userId,
  title,
  content,
  share,
  onSaved,
  onClose,
}: {
  promptId: string;
  userId: string;
  title: string;
  content: string;
  /** The share state from the card (features/prompts/hooks/use-share-status.ts). */
  share: ShareStatus;
  /**
   * Puts the new text in the list only once it is written: the history reloads on a new text and would otherwise still see the old
   * number of versions.
   */
  onSaved: (content: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const fieldId = useId();
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  // The text the editor took over when opening: the change is based on it alone.
  const [base] = useState(content);
  const [text, setText] = useState(content);
  const [confirmingRisks, setConfirmingRisks] = useState(false);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [saving, setSaving] = useState(false);

  const next = text.trim() ? text : "";
  const unchanged = next === base;
  // While the confirmation stands, "anyway" applies only to what it shows: if the prompt is reported as private meanwhile, it
  // disappears, and saving is an ordinary save again.
  const risks = confirmingRisks ? risksBeforeWriting(share, next) : [];

  async function save(confirmed: boolean) {
    if (!next || unchanged || saving) return;
    if (!confirmed && risksBeforeWriting(share, next).length > 0) {
      setConfirmingRisks(true);
      return;
    }
    setSaving(true);
    const change = { id: promptId, userId, patch: { prompt: next }, expectedPrompt: base };
    const written = await writeSavedPrompt(createClient(), change);
    setSaving(false);
    if (written.status !== "written") {
      toast(writeFailureToast(t, written.status, t.prompts.edit.failed, t.prompts.changedElsewhereDraft));
      return;
    }
    onSaved(next);
    toast({ title: t.prompts.edit.saved, variant: "success" });
    onClose();
    router.refresh();
  }

  function handleEscape(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // During an input method (IME) Escape only cancels the composition. While saving the editor waits.
    if (e.key !== "Escape" || e.nativeEvent.isComposing || saving) return;
    if (text === base) {
      onClose();
      return;
    }
    // The event ends here: the confirmation listens to Escape itself and would otherwise close again at once.
    e.stopPropagation();
    setConfirmingDiscard(true);
  }

  return (
    <div className="border-b border-border px-4 py-3">
      <label htmlFor={fieldId} className="mb-1.5 block text-[12.5px] font-medium text-foreground/80">
        {fmt(t.prompts.edit.field, { title })}
      </label>
      <textarea
        id={fieldId}
        ref={fieldRef}
        autoFocus
        value={text}
        maxLength={MAX_ASSISTANT_MESSAGE_CHARS}
        onChange={(e) => {
          setText(e.target.value);
          setConfirmingRisks(false);
        }}
        onKeyDown={handleEscape}
        rows={12}
        className="block w-full resize-y rounded-md border border-border bg-background px-3 py-2 font-mono text-[13px] leading-relaxed text-foreground focus:border-ring focus:outline-hidden focus:ring-2 focus:ring-ring/20"
      />
      <p className="mt-1 text-right text-[12px] text-tertiary">
        {fmt(t.prompts.edit.count, { n: text.length, max: MAX_ASSISTANT_MESSAGE_CHARS })}
      </p>
      {share.status === "shared" && <p className="mt-1 text-[12.5px] text-secondary">{t.prompts.edit.sharedHint}</p>}
      <PublicRiskAlert risks={risks} className="mt-2" />
      <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
        {unchanged && <span className="mr-auto text-[12px] text-tertiary">{t.prompts.edit.unchanged}</span>}
        <button
          type="button"
          onClick={onClose}
          className="rounded-md px-2.5 py-1 text-[12.5px] text-secondary transition-colors hover:bg-surface-hover hover:text-foreground"
        >
          {t.common.cancel}
        </button>
        <button
          type="button"
          onClick={() => void save(risks.length > 0)}
          disabled={!next || unchanged || saving}
          className="rounded-md bg-accent-subtle px-2.5 py-1 text-[12.5px] font-medium text-accent-text transition-colors hover:bg-accent/15 disabled:opacity-60"
        >
          {risks.length > 0 ? t.prompts.edit.saveAnyway : t.prompts.edit.save}
        </button>
      </div>
      <ConfirmDialog
        open={confirmingDiscard}
        title={t.prompts.edit.discardTitle}
        description={fmt(t.prompts.edit.discardBody, { title })}
        confirmLabel={t.prompts.edit.discard}
        busyLabel={t.prompts.edit.discard}
        onConfirm={onClose}
        onCancel={() => {
          setConfirmingDiscard(false);
          fieldRef.current?.focus();
        }}
      />
    </div>
  );
}
