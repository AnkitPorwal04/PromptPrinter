"use client";

import type { VersionTarget } from "@/shared/lib/prompt-versions";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChatNotices } from "@/features/chat/components/chat-notices";
import { ChatThread } from "@/features/chat/components/chat-thread";
import { ChatComposer } from "@/features/chat/components/chat-composer";
import { VoiceBar } from "@/features/chat/components/voice-bar";
import { VoiceConsentDialog } from "@/features/chat/components/voice-consent-dialog";
import { useVoiceConsent } from "@/features/chat/hooks/use-voice-consent";
import { useAttachNotice } from "@/features/chat/hooks/use-attach-notice";
import { useChatScroll } from "@/features/chat/hooks/use-chat-scroll";
import { useChatTurn } from "@/features/chat/hooks/use-chat-turn";
import { useStableCallback } from "@/features/chat/hooks/use-stable-callback";
import { resolveVariant, resolveEmptyState } from "@/features/chat/lib/chat-variants";
import type { Msg } from "@/features/chat/lib/chat-wire";
import { useLocale, useT } from "@/shared/i18n/provider";
import { plural } from "@/shared/i18n/format";
import { startFromCaret } from "@/shared/lib/start-from-prompt";

// Orchestrator only, every UI role that used to live inline here now has its
// own file (chat-empty-state, chat-result-panel, chat-transcript,
// chat-composer, chat-markdown; the variant/empty-state data lives in
// lib/chat-variants.ts). This component owns the actual chat state
// (transcript, in-flight send) and composes the pieces, a UX change to, say,
// the composer no longer risks touching markdown rendering or the
// empty-state copy along the way.
export function Chat({
  projectId,
  initialMessages,
  initialConversationId,
  initialInput,
  fromPromptId,
  versionTarget,
  hasResults = false,
  savedPrompts,
  name,
  needsKey = false,
  freePromptsLeft = null,
}: {
  projectId?: string;
  initialMessages?: Msg[];
  initialConversationId?: string;
  /** Starting text in the input ("Use as starting point", ?from=), not sent. */
  initialInput?: string;
  /** The saved prompt behind initialInput; the first turn records it as the chat's origin. */
  fromPromptId?: string;
  /** What saving offers a new version of (server/prompt-version-target.ts). */
  versionTarget?: VersionTarget | null;
  /** For project chats: whether saved results exist (drives the empty-state copy). */
  hasResults?: boolean;
  /** Prompt text of every result already saved in this project (QA F-7: dedup without a migration). */
  savedPrompts?: string[];
  /** The user's display name, personalizes the unified empty-state greeting. */
  name?: string | null;
  /** Free without an own key: /api/chat will refuse, so say so up front. */
  needsKey?: boolean;
  /** Free without a key in the free allowance: how many prompts are left (server/free-trial.ts). */
  freePromptsLeft?: number | null;
}) {
  // A project chat is its own context; every standalone chat is the one
  // unified chat. See lib/chat-variants.ts for what each variant means.
  const t = useT();
  const locale = useLocale();
  const variant = resolveVariant(projectId);
  const { heading, placeholder } = resolveEmptyState(variant, hasResults, name, t.chat);


  const { attachments, attachNotice, clearAttachNotice, addFiles } = useAttachNotice();
  const turn = useChatTurn({
    projectId,
    initialMessages,
    initialConversationId,
    initialInput,
    fromPromptId,
    needsKey,
    freePromptsLeft,
    attachments,
    clearAttachNotice,
  });
  const { messages, input, setInput, loading, busy, pending, justFinished, send, stop } = turn;
  const { endRef, resultRef } = useChatScroll({
    messages,
    busy,
    streamedChars: pending?.text.length ?? 0,
  });
  // Starting ideas in the empty standalone chat (#156): a tap fills the field and puts the cursor at the end, sending only when the
  // user wants it.
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const pickSuggestion = (text: string) => {
    setInput(text);
    requestAnimationFrame(() => {
      const el = composerRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(text.length, text.length);
    });
  };
  // The callbacks to the history keep their identity: a new one per render would redraw all finished messages on every piece of text
  // and every keystroke (chat.render.test.tsx).
  const editMessage = useStableCallback(turn.editMessage);
  // Refining by tap (#245): the prepared message goes out as an ordinary turn. Text already started in the input stays (send() empties
  // the field, here it comes back).
  const refine = useStableCallback((message: string) => {
    const draft = input;
    void send(message);
    if (draft) setInput(draft);
  });
  const focusComposer = useCallback(() => composerRef.current?.focus(), []);
  // A starting text: cursor at the end of the first line, where the person writes what should change about the prompt.
  useEffect(() => {
    const el = composerRef.current;
    if (!initialInput || !el) return;
    const caret = startFromCaret(initialInput);
    el.focus();
    el.setSelectionRange(caret, caret);
    el.scrollTop = 0;
  }, [initialInput]);
  const [voiceOpen, setVoiceOpen] = useState(false);
  // Before the first dictation we ask: Chrome and Edge send the recording to Google or Microsoft. The consent applies per browser.
  const voiceConsent = useVoiceConsent();
  const [consentOpen, setConsentOpen] = useState(false);

  // The "taking a little longer" hint is NOT repeated here: its bubble (DolphinLoader) is already a role="status" region, so it is
  // announced from there, and a second announcement of the same sentence would read it twice.
  //
  // What a screen reader actually needs to hear: that a reply started, and that it finished: two discrete events, not the reply
  // streaming in character by character. The text itself stays readable at the user's own pace in the log above.
  // A cut-off reply announces itself with its notice instead of "finished". Exactly ONE live region carries the status: every further
  // one with the same text announces it twice.
  const liveStatus = loading
    ? t.chat.statusWriting
    : pending !== null
      ? t.chat.statusRevealing
      : justFinished
        ? t.chat.statusDone
        : messages.at(-1)?.truncated
          ? t.chat.truncated
          : "";

  return (
    <div className="flex flex-col gap-5">
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {liveStatus}
      </div>
      <ChatThread
        messages={messages}
        heading={heading}
        busy={busy}
        loading={loading}
        pending={pending}
        retrying={turn.retrying}
        justFinished={justFinished}
        lastAssistantIndex={turn.lastAssistantIndex}
        projectId={projectId}
        savedPrompts={savedPrompts}
        conversationId={turn.conversationId}
        versionTarget={versionTarget}
        resultRef={resultRef}
        endRef={endRef}
        onEdit={editMessage}
        onRegenerate={turn.regenerate}
        onRevealed={turn.commitReply}
        suggestionsLabel={variant === "general" ? t.chat.emptyStartersLabel : undefined}
        suggestions={variant === "general" ? t.chat.emptyStarters : undefined}
        onPickSuggestion={variant === "general" ? pickSuggestion : undefined}
        onRefine={refine}
        onRefineOther={focusComposer}
      />

      <ChatNotices
        keyRequired={turn.keyRequired}
        keyNoticeReason={turn.keyNoticeReason}
        onKeyConnected={turn.dismissKeyNotice}
        consentRequired={turn.consentRequired}
        onConsentGranted={async () => {
          turn.dismissConsentNotice();
          // The message is still in the input (the turn was rolled back): send now.
          await send();
        }}
        error={turn.error}
        retryAfter={turn.retryAfter}
        input={input}
        busy={busy}
        onResend={send}
        attachNotice={attachNotice}
        persistWarning={turn.persistWarning}
      />

      {/* Voice mode swaps in for the composer rather than covering the page:
          the transcript above stays visible and scrollable throughout, so
          talking to Finn never feels like leaving the chat. It runs the same
          turn through the same `send`, so a spoken conversation lands in this
          transcript and is persisted exactly like a typed one. */}
      {voiceOpen ? (
        <VoiceBar
          onClose={() => setVoiceOpen(false)}
          onSubmit={send}
          onRevokeConsent={() => {
            voiceConsent.revoke();
            setVoiceOpen(false);
          }}
        />
      ) : (
        <ChatComposer
          input={input}
          onInputChange={setInput}
          placeholder={placeholder}
          inputRef={composerRef}
          loading={busy}
          onSend={() => send()}
          onStop={stop}
          onVoice={() => (voiceConsent.granted ? setVoiceOpen(true) : setConsentOpen(true))}
          attachments={attachments.items}
          attachPending={attachments.pending}
          onAddFiles={addFiles}
          onRemoveAttachment={attachments.remove}
        />
      )}

      {turn.freePromptsLeft !== null && turn.freePromptsLeft > 0 && !turn.keyRequired && (
        <p className="-mt-3 px-1 text-[12px] text-tertiary" data-testid="free-prompts-left">
          {plural(t.chat.freePromptsLeft, turn.freePromptsLeft, locale)}
        </p>
      )}

      <VoiceConsentDialog
        open={consentOpen}
        onAccept={() => {
          voiceConsent.grant();
          setConsentOpen(false);
          setVoiceOpen(true);
        }}
        onCancel={() => setConsentOpen(false)}
      />
    </div>
  );
}
