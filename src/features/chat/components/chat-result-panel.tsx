"use client";

import type { VersionTarget } from "@/shared/lib/prompt-versions";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import { PromptCopiedContext } from "@/features/chat/lib/prompt-copied";
import { MarkdownMessage } from "@/features/chat/components/chat-markdown";
import { ChatReplyActions } from "@/features/chat/components/chat-transcript";
import { RefineChips } from "@/features/chat/components/refine-chips";
import { PlaceholderForm } from "@/shared/ui/placeholder-form";
import { SavePromptButton } from "@/features/chat/components/save-prompt-button";
import { PromptActions } from "@/features/chat/components/prompt-actions";
import { TruncatedNote } from "@/features/chat/components/truncated-note";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { extractPrompt } from "@/shared/lib/saved-prompts";
import { useT } from "@/shared/i18n/provider";

// The current result, first-class: a document-like panel (not a chat bubble) that carries the newest assistant reply. Reading is
// calm and full-width. Copying the prompt stays on the prompt block itself (MarkdownMessage's CodeBlock); the header offers "Save"
// so a good prompt can be kept in the user's saved-prompt library, and the footer carries the same copy/export actions as an older
// reply (#150). The title follows the content: "Your prompt" once there is a prompt block, "Finn's reply" for anything else, e.g. his
// follow-up question, which is not a result.
//
// Saving is project-independent, so it only needs an actual prompt to exist.
//
// `memo`: the panel shows a finished reply. While the next one arrives or is typed, it stays put.
export const ChatResultPanel = memo(function ChatResultPanel({
  content,
  projectId,
  savedPrompts,
  conversationId,
  versionTarget,
  index = 0,
  typed,
  busy = false,
  truncated = false,
  onRefine,
  onRefineOther,
}: {
  content: string;
  /** Present for project chats; omitted (or null) for a global chat's save. */
  projectId?: string | null;
  /** Prompt text of every result already saved (project-scoped, or every one of this user's for a global chat). */
  savedPrompts?: string[];
  /** The chat saved from; a new prompt records it. */
  conversationId?: string;
  /** What saving offers a new version of. */
  versionTarget?: VersionTarget | null;
  /** Position of the reply in the chat, names the export file the same way the older replies do. */
  index?: number;
  /** What the person wrote in the conversation; turns on the prompt check. */
  typed?: string;
  /** While a turn runs, the panel offers no refining. */
  busy?: boolean;
  /** The reply is not complete: a notice stands above it before it is copied. */
  truncated?: boolean;
  /** A tap on "Shorter", "More formal" …: sends the prepared message (#245). */
  onRefine?: (message: string) => void;
  /** "Other": only puts the cursor in the input. */
  onRefineOther?: () => void;
}) {
  const t = useT();
  const savablePrompt = extractPrompt(content);
  const alreadySaved = savablePrompt ? (savedPrompts?.includes(savablePrompt) ?? false) : false;
  // Once placeholders are filled in, open and trial run take this version (what is saved is still the one with placeholders).
  const [filled, setFilled] = useState<string | null>(null);
  // Finn at the result: thinks while a turn runs, delivers at the finished prompt and is briefly happy after copying.
  const [celebrating, setCelebrating] = useState(false);
  const celebrateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onPromptCopied = useCallback(() => {
    setCelebrating(true);
    if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
    celebrateTimer.current = setTimeout(() => setCelebrating(false), 2400);
  }, []);
  useEffect(() => () => {
    if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
  }, []);
  const finnState = busy ? "thinking" : celebrating ? "celebrating" : savablePrompt ? "delivering" : "explaining";

  return (
    <PromptCopiedContext.Provider value={onPromptCopied}>
    <section
      aria-label={t.chat.resultLabel}
      className="overflow-hidden rounded-2xl border border-border-strong bg-surface-raised"
    >
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-7">
        <div className="flex items-center gap-2">
          {/* Small and calm: the state changes, the motion is the state's gentle preset and drops out under reduced motion (AnimatedMascot). */}
          <span data-testid="result-finn" data-state={finnState} className="shrink-0">
            <AnimatedMascot state={finnState} size={22} alt="" />
          </span>
          <span className="text-[13px] font-medium text-foreground/75">{savablePrompt ? t.chat.resultTitlePrompt : t.chat.resultTitleReply}</span>
        </div>
        {savablePrompt && (
          <SavePromptButton
            projectId={projectId}
            conversationId={conversationId}
            versionTarget={versionTarget}
            prompt={savablePrompt}
            initiallySaved={alreadySaved}
          />
        )}
      </header>

      {truncated && <TruncatedNote advice className="border-b px-4 py-2.5 md:px-7" />}

      {/* Larger, looser type than a chat bubble, this is meant to be read. */}
      <div className="px-3 py-4 text-[14px] leading-[1.7] text-foreground/90 md:px-7 md:py-6">
        <MarkdownMessage content={content} typed={typed} />
      </div>

      {/* Two siblings, two key spaces: without filled-in placeholders the text would be the same for both, and React matches children with equal keys wrongly (the form would lose its state while typing). */}
      {savablePrompt && (
        <PlaceholderForm key={`platzhalter:${savablePrompt}`} prompt={savablePrompt} onFilledChange={setFilled} />
      )}

      {savablePrompt && (
        <PromptActions
          key={`aktionen:${filled ?? savablePrompt}`}
          prompt={filled ?? savablePrompt}
          original={savablePrompt}
        />
      )}

      {/* Same actions as under an older reply (#150): the prompt that just got
          finished is the moment you most want to export it. */}
      <footer className="border-t border-border px-2 py-2 md:px-6">
        <ChatReplyActions content={content} index={index} />
      </footer>

      {savablePrompt && !busy && onRefine && onRefineOther && (
        <RefineChips onRefine={onRefine} onOther={onRefineOther} />
      )}
    </section>
    </PromptCopiedContext.Provider>
  );
});
