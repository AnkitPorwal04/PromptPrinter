"use client";

import type { VersionTarget } from "@/shared/lib/prompt-versions";
import { Fragment, memo, useMemo, type RefObject } from "react";
import { RotateCcw } from "lucide-react";
import { ChatEmptyState } from "@/features/chat/components/chat-empty-state";
import { ChatResultPanel } from "@/features/chat/components/chat-result-panel";
import { TruncatedNote } from "@/features/chat/components/truncated-note";
import {
  ChatUserBubble,
  ChatAssistantBubble,
  ChatTyping,
  ChatStreamingReply,
  ChatFinishedMarker,
} from "@/features/chat/components/chat-transcript";
import type { Msg } from "@/features/chat/lib/chat-wire";
import { useT } from "@/shared/i18n/provider";
import { extractPrompt } from "@/shared/lib/saved-prompts";
import { isUuid } from "@/shared/lib/uuid";

// "Done, your prompt is ready." only applies if the last reply carries a finished prompt: after Finn's follow-up question there is
// nothing to copy yet. The yardstick is the same as for the title "Your prompt" (chat-result-panel.tsx). The condition lives here
// and not at justFinished, which also carries the announcement "Reply finished." (chat.tsx): that applies to every reply.
const carriesPrompt = (reply: Msg | undefined) => reply !== undefined && extractPrompt(reply.content) !== null;

// The user's own question with the way to edit it. The callback is created here from the id, so `memo` gets equal values for every
// row as long as nothing about it changes.
const UserTurn = memo(function UserTurn({
  id,
  content,
  attachments,
  editable,
  onEdit,
}: {
  id: string;
  content: string;
  attachments: Msg["attachments"];
  editable: boolean;
  onEdit: (id: string, next: string) => Promise<string | null>;
}) {
  return (
    <ChatUserBubble
      content={content}
      attachments={attachments}
      onEdit={editable ? (next) => void onEdit(id, next) : undefined}
    />
  );
});

// A chat's history: greeting or messages, the current reply as the result, the reply in progress, "Regenerate". Pure presentation;
// the state lives in useChatTurn.
//
// This component redraws on every piece of text. The rows below are therefore `memo` and get only values that stay the same while
// writing: whoever adds a property gives it the same identity per render (chat.render.test.tsx).
export function ChatThread({
  messages,
  heading,
  busy,
  loading,
  pending,
  retrying,
  justFinished,
  lastAssistantIndex,
  projectId,
  savedPrompts,
  conversationId,
  versionTarget,
  resultRef,
  endRef,
  onEdit,
  onRegenerate,
  onRevealed,
  suggestionsLabel,
  suggestions,
  onPickSuggestion,
  onRefine,
  onRefineOther,
}: {
  messages: Msg[];
  heading: string;
  busy: boolean;
  loading: boolean;
  pending: { text: string; complete: boolean } | null;
  retrying: boolean;
  justFinished: boolean;
  lastAssistantIndex: number;
  projectId?: string;
  savedPrompts?: string[];
  conversationId?: string;
  versionTarget?: VersionTarget | null;
  resultRef: RefObject<HTMLDivElement | null>;
  endRef: RefObject<HTMLDivElement | null>;
  onEdit: (id: string, next: string) => Promise<string | null>;
  onRegenerate: () => Promise<string | null>;
  onRevealed: (text: string, celebrate?: boolean) => void;
  /** Starter ideas of the empty chat; omitted where the chat has its own context (a project). */
  suggestionsLabel?: string;
  suggestions?: readonly string[];
  onPickSuggestion?: (text: string) => void;
  /** Refining by tap (#245): sends the prepared message. */
  onRefine?: (message: string) => void;
  onRefineOther?: () => void;
}) {
  const t = useT();
  // What the person wrote themselves: the yardstick of the prompt check for links and targets.
  const typed = useMemo(
    () => messages.filter((m) => m.role === "user").map((m) => m.content).join("\n"),
    [messages]
  );
  // min-h keeps this area (and the composer right below it) roughly the
  // same height whether it's showing the empty state or a short first
  // exchange, otherwise the composer visibly jumps up the moment the
  // empty state's own min-height goes away after the first reply.
  return (
        <div className="min-h-[58dvh]">
          {messages.length === 0 ? (
            <ChatEmptyState
              heading={heading}
              suggestionsLabel={suggestionsLabel}
              suggestions={suggestions}
              onPick={onPickSuggestion}
            />
          ) : (
            // role="log" WITHOUT a live region. It used to carry
            // aria-live="polite", which meant every text delta changed the
            // contents of a live region and screen readers re-announced the
            // growing reply token by token — unusable noise, on the one surface
            // that matters most here. Live regions are for finished status
            // messages, not for continuously growing text, so the announcements
            // moved to the dedicated status line below and this is just a
            // navigable log now.
            <div role="log" className="flex flex-col gap-6">
              {messages.map((m, i) =>
                m.role === "user" ? (
                  <UserTurn
                    key={m.id}
                    id={m.id}
                    content={m.content}
                    attachments={m.attachments}
                    // No editing while a turn runs: rewriting the question that is being answered would produce a history that doesn't fit together.
                    // Neither when the message carries attachments and its real row id isn't known yet: without it the files couldn't be moved to the
                    // new version and would be lost with the old one.
                    editable={!(busy || (m.attachments?.length && !isUuid(m.id)))}
                    onEdit={onEdit}
                  />
                ) : i === lastAssistantIndex ? (
                  <div key={m.id} ref={resultRef} className="scroll-mt-24">
                    <ChatResultPanel
                      content={m.content}
                      projectId={projectId}
                      savedPrompts={savedPrompts}
                      conversationId={conversationId}
                      versionTarget={versionTarget}
                      index={i}
                      typed={typed}
                      busy={busy || pending !== null}
                      truncated={m.truncated}
                      onRefine={onRefine}
                      onRefineOther={onRefineOther}
                    />
                  </div>
                ) : (
                  <Fragment key={m.id}>
                    <ChatAssistantBubble content={m.content} index={i} typed={typed} />
                    {/* The list's gap (gap-6) doesn't count here: the notice belongs to the reply above it. */}
                    {m.truncated && <TruncatedNote className="-mt-4 self-start rounded-md border px-3 py-2" />}
                  </Fragment>
                )
              )}
              {loading && pending === null && <ChatTyping retrying={retrying} />}
              {pending !== null && (
                <ChatStreamingReply
                  text={pending.text}
                  complete={pending.complete}
                  onRevealed={onRevealed}
                />
              )}
              {/* Only when the last character of a prompt is there: the answer to "Is it finished, can I copy it now?". */}
              {justFinished && pending === null && carriesPrompt(messages[lastAssistantIndex]) && <ChatFinishedMarker />}

              {/* Regenerate. Sits below the last reply because it refers to exactly that one, and only when idle, so it doesn't compete with the stop button in the composer during a running turn. For a tool whose promise is "don't burn credits" that is the fitting way back: sharpen a reply without opening a new chat and paying for the whole context again. */}
              {lastAssistantIndex !== -1 && !busy && pending === null && (
                <div className="flex justify-start">
                  <button
                    type="button"
                    onClick={() => void onRegenerate()}
                    className="touch-hit-y relative inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] text-secondary transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
                    {t.chat.regenerate}
                  </button>
                </div>
              )}
              <div ref={endRef} className="h-0 scroll-mb-32" />
            </div>
          )}
        </div>
  );
}
