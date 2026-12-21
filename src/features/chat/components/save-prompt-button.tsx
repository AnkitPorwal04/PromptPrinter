"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bookmark, Check, ChevronDown, Loader2, TriangleAlert } from "lucide-react";
import { createClient } from "@/shared/supabase/client";
import { useToast } from "@/shared/ui/toast";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { derivePromptTitle } from "@/shared/lib/saved-prompts";
import { saveChatPrompt } from "@/features/chat/lib/save-chat-prompt";
import { offersNewVersion, type VersionTarget } from "@/shared/lib/prompt-versions";
import { fetchShareStatus, mayBePublic, publicRisks, riskSummary, type ShareStatus } from "@/shared/lib/prompt-share-status";
import type { PromptRisk } from "@/shared/lib/prompt-check";
import { fmt } from "@/shared/i18n/format";
import { useT } from "@/shared/i18n/provider";

type SaveState = "idle" | "choosing" | "saving" | "saved";

// "Save prompt" in the chat's result panel. Writing happens with the browser client under RLS (saved_prompts' policies check
// account, project and chat), without an API route and without a model call.
//
// New or new version: if there is a candidate (last saved from this chat, otherwise the origin from "Use as starting point";
// server/prompt-version-target.ts) with a different text, saving unfolds two ways. "New version" changes only the candidate's text,
// the database creates the version (migration 0061); the title stays. If the candidate was changed elsewhere in the meantime it
// writes nothing (shared/lib/saved-prompt-write.ts). "New prompt" creates a row and records the chat (`conversation_id`). Without a
// candidate it stays one click.
//
// An already saved text (`initiallySaved`) starts and stays in the "saved" state, so the same prompt doesn't land in the list twice.
//
// If the candidate is shared by link, a new version is immediately under the link. If the check finds keys or personal details in
// the text, saving therefore first reads the share state (shared/lib/prompt-share-status.ts) and, for a shared or unreadable state,
// asks in a dialog, like editing on the card. A new prompt isn't shared anywhere yet and doesn't ask.
export function SavePromptButton({
  projectId,
  conversationId,
  versionTarget,
  prompt,
  initiallySaved = false,
}: {
  /** Missing (or null) in a chat without a project. */
  projectId?: string | null;
  /** The chat saved from; a new prompt records it. */
  conversationId?: string | null;
  /** What saving offers a new version of. */
  versionTarget?: VersionTarget | null;
  prompt: string;
  initiallySaved?: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [state, setState] = useState<SaveState>(initiallySaved ? "saved" : "idle");
  // The question before a new version: what was found and which share state applied. The content stays while the dialog fades out;
  // it is open only with `asking`.
  const [riskCheck, setRiskCheck] = useState<{ risks: PromptRisk[]; share: ShareStatus } | null>(null);
  const [asking, setAsking] = useState(false);
  const choicesId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const target = offersNewVersion(versionTarget, prompt) ? versionTarget : null;
  const targetTitle = target ? target.title || derivePromptTitle(target.prompt, t.prompts.fallbackTitle) : "";

  // When unfolded, Escape and a click outside close the choice, focus returns to the button.
  useEffect(() => {
    if (state !== "choosing") return;
    const close = (refocus: boolean) => {
      setState("idle");
      if (refocus) toggleRef.current?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(true);
    };
    const onPointer = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [state]);

  async function save(mode: "new" | "version", confirmed = false) {
    if (state === "saving" || state === "saved") return;
    setState("saving");
    setAsking(false);

    if (mode === "version" && target && !confirmed) {
      const risks = publicRisks(prompt);
      if (risks.length > 0) {
        const share = await fetchShareStatus(target.id);
        if (mayBePublic(share)) {
          setState("idle");
          setRiskCheck({ risks, share });
          setAsking(true);
          return;
        }
      }
    }

    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setState("idle");
      toast({ title: t.chat.notSignedIn, description: t.chat.signInToSave, variant: "error" });
      return;
    }

    const outcome = await saveChatPrompt(supabase, {
      userId: user.id,
      prompt,
      versionOf: mode === "version" ? target : null,
      projectId,
      conversationId,
      fallbackTitle: t.prompts.fallbackTitle,
    });

    if (outcome !== "written") {
      setState("idle");
      toast(
        outcome === "changed"
          ? { title: t.prompts.changedElsewhere, description: t.prompts.changedElsewhereBody, variant: "error" }
          : { title: t.chat.saveFailed, description: t.chat.saveFailedBody, variant: "error" }
      );
      return;
    }

    setState("saved");
    toast({
      title: mode === "version" ? fmt(t.chat.versionSaved, { title: targetTitle }) : t.chat.promptSaved,
      variant: "success",
    });
    // The count in the project and the candidate for the next save come from the server.
    router.refresh();
  }

  const label = state === "saving" ? t.chat.saving : state === "saved" ? t.common.saved : t.common.save;
  const icon =
    state === "saving" ? (
      <Loader2 className="h-3.5 w-3.5 animate-spin" />
    ) : state === "saved" ? (
      <Check className="h-3.5 w-3.5 text-success" />
    ) : (
      <Bookmark className="h-3.5 w-3.5" />
    );
  const buttonClass =
    "inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-[12px] text-foreground/70 transition-colors hover:border-border-strong hover:text-foreground disabled:opacity-70";

  if (!target || state === "saved") {
    return (
      <button type="button" onClick={() => void save("new")} disabled={state !== "idle"} className={buttonClass}>
        {icon}
        {label}
      </button>
    );
  }

  return (
    <div ref={boxRef} className="relative">
      <button
        ref={toggleRef}
        type="button"
        aria-expanded={state === "choosing"}
        aria-controls={choicesId}
        onClick={() => setState(state === "choosing" ? "idle" : "choosing")}
        disabled={state === "saving"}
        className={buttonClass}
      >
        {icon}
        {label}
        <ChevronDown aria-hidden className="h-3 w-3" />
      </button>
      {state === "choosing" && (
        <div
          id={choicesId}
          role="group"
          aria-label={t.chat.saveChoices}
          className="absolute right-0 top-full z-20 mt-1.5 flex w-64 max-w-[calc(100vw-2rem)] flex-col gap-1 rounded-lg border border-border-strong bg-surface-raised p-1.5 shadow-elevated"
        >
          <button
            type="button"
            onClick={() => void save("version")}
            className="rounded-md px-2.5 py-2 text-left text-[13px] text-foreground hover:bg-surface-hover focus-visible:bg-surface-hover"
          >
            <span className="block font-medium">{t.chat.saveAsVersion}</span>
            <span className="block truncate text-[12px] text-secondary">{fmt(t.chat.saveAsVersionOf, { title: targetTitle })}</span>
          </button>
          <button
            type="button"
            onClick={() => void save("new")}
            className="rounded-md px-2.5 py-2 text-left text-[13px] text-foreground hover:bg-surface-hover focus-visible:bg-surface-hover"
          >
            <span className="block font-medium">{t.chat.saveAsNew}</span>
            <span className="block text-[12px] text-secondary">{t.chat.saveAsNewHint}</span>
          </button>
        </div>
      )}
      <ConfirmDialog
        open={asking}
        title={t.chat.versionRisk.title}
        description={
          <>
            <span className="block">
              {fmt(riskCheck?.share.status === "shared" ? t.chat.versionRisk.shared : t.chat.versionRisk.unknown, {
                title: targetTitle,
              })}
            </span>
            <span className="mt-3 flex gap-2 rounded-lg bg-warning/10 px-3 py-2 text-[13px] text-foreground">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
              <span>
                {t.share.riskIntro} {riskSummary(riskCheck?.risks ?? [], t.chat.promptCheck)}
              </span>
            </span>
          </>
        }
        confirmLabel={t.prompts.edit.saveAnyway}
        busyLabel={t.chat.saving}
        onConfirm={() => void save("version", true)}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}
