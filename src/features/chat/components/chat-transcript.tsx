"use client";

import { memo, useEffect, useRef, useState } from "react";
import { Copy, Check, Download, Pencil } from "lucide-react";
import { m, useReducedMotion } from "framer-motion";
import { Button } from "@/shared/ui/button";
import { DolphinLoader } from "@/shared/brand/dolphin-loader";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import { MarkdownMessage } from "@/features/chat/components/chat-markdown";
import { MessageAttachments } from "@/features/chat/components/attachment-chips";
import type { AttachmentView } from "@/shared/lib/chat-attachments";
import { useCopyToClipboard } from "@/shared/lib/use-copy-to-clipboard";
import { useSmoothStream } from "@/features/chat/hooks/use-smooth-stream";
import { downloadFile } from "@/shared/lib/utils";
import { markAiMarkdown } from "@/shared/lib/ai-marker";
import { MAX_USER_MESSAGE_CHARS } from "@/shared/lib/chat-limits";
import { useT } from "@/shared/i18n/provider";
import { isConfirmKey } from "@/shared/lib/confirm-key";

// The message-list rendering family: one component per row that can appear
// in the transcript (a user turn, an older assistant turn, the in-flight
// typing indicator, the reply being written, the finished marker). The
// current/newest assistant reply is its own thing, see chat-result-panel.tsx.

export function ChatUserBubble({
  content,
  attachments,
  onEdit,
}: {
  content: string;
  /**
   * Photos and files this message brought along. They stand ABOVE the bubble and not in it: an image is no text, and a preview in a
   * text-sized bubble would give it the wrong width.
   */
  attachments?: AttachmentView[];
  /**
   * Editing the own question. Missing while a turn runs: rewriting the question that is being answered mid-stream would produce a
   * history that doesn't fit together.
   */
  onEdit?: (next: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(content);
  const t = useT();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (editing) textareaRef.current?.focus();
  }, [editing]);

  function start() {
    setDraft(content);
    setEditing(true);
  }

  function save() {
    setEditing(false);
    const next = draft.trim();
    if (next && next !== content) onEdit?.(next);
  }

  if (editing) {
    return (
      <div className="flex justify-end">
        <div className="w-full max-w-[80%]">
          {/* Only the text is edited, the files stay attached. */}
          {attachments && attachments.length > 0 && (
            <div className="mb-2">
              <MessageAttachments attachments={attachments} />
            </div>
          )}
          <textarea
            ref={textareaRef}
            value={draft}
            maxLength={MAX_USER_MESSAGE_CHARS}
            rows={Math.min(10, draft.split("\n").length + 1)}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // As in the composer: Enter sends, Shift+Enter breaks the line, Escape discards.
              if (isConfirmKey(e) && !e.shiftKey) {
                e.preventDefault();
                save();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setEditing(false);
              }
            }}
            aria-label={t.chat.editMessage}
            className="w-full resize-y rounded-2xl border border-accent/40 bg-surface px-4 py-2.5 text-[13.5px] leading-relaxed text-foreground focus:border-ring focus:outline-hidden focus:ring-2 focus:ring-ring/20"
          />
          <div className="mt-1.5 flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-md px-2 py-1 text-[12.5px] text-secondary transition-colors hover:bg-surface-hover hover:text-foreground"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              onClick={save}
              disabled={!draft.trim() || draft.trim() === content}
              className="rounded-md bg-primary px-2.5 py-1 text-[12.5px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {t.chat.resendEdited}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="group flex items-start justify-end gap-1.5">
      {onEdit && (
        <button
          type="button"
          onClick={start}
          aria-label={t.chat.editMessage}
          // Permanently visible on touch (same reason as for the chat list's row actions): a hover reveal leaves touch devices without a
          // reliable way to the button.
          className="touch-hit relative mt-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-100 transition-opacity hover:text-foreground focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
        >
          <Pencil className="h-3.5 w-3.5" strokeWidth={1.8} />
        </button>
      )}
      <div className="flex min-w-0 max-w-[80%] flex-col items-end gap-2">
        {attachments && attachments.length > 0 && <MessageAttachments attachments={attachments} />}
        <div className="rounded-2xl rounded-br-sm bg-accent-subtle border border-accent/30 px-4 py-2.5 text-[13.5px] leading-relaxed text-foreground whitespace-pre-wrap">
          {content}
        </div>
      </div>
    </div>
  );
}

/**
 * Message-level actions of a finished reply: copying the whole reply is the
 * primary move and must exist even when the reply has no fenced prompt block,
 * and the export hands it over as a Markdown file. One component for the older
 * replies (ChatAssistantBubble) and the newest one (ChatResultPanel), so the
 * newest reply can't have fewer actions than the ones before it (#150).
 */
export function ChatReplyActions({ content, index }: { content: string; index: number }) {
  const t = useT();
  const { copied, copy } = useCopyToClipboard();

  function exportMd() {
    // Als KI-Inhalt maschinenlesbar gekennzeichnet (EU-KI-Verordnung Art. 50 Abs. 2, shared/lib/ai-marker.ts).
    downloadFile(`prompt-${index + 1}.md`, markAiMarkdown(content), "text/markdown");
  }

  return (
    <div className="flex items-center gap-1">
      <Button size="sm" variant="ghost" onClick={() => copy(content)}>
        {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
        {copied ? t.common.copied : t.chat.copyReply}
      </Button>
      <Button size="sm" variant="ghost" onClick={exportMd}>
        <Download className="h-3.5 w-3.5" />
        {t.chat.exportReply}
      </Button>
    </div>
  );
}

// `memo`: a finished reply doesn't change while the next one is written or typed.
export const ChatAssistantBubble = memo(function ChatAssistantBubble({
  content,
  index,
  typed,
}: {
  content: string;
  index: number;
  /** What the person wrote in the conversation; turns on the prompt check. */
  typed?: string;
}) {
  return (
    <div className="flex justify-start">
      <div className="max-w-[88%] w-full">
        <div className="rounded-2xl rounded-bl-sm border border-border bg-surface px-4 py-3 text-[13.5px] leading-relaxed text-foreground/85">
          <MarkdownMessage content={content} typed={typed} />
        </div>
        <div className="mt-1.5">
          <ChatReplyActions content={content} index={index} />
        </div>
      </div>
    </div>
  );
});

/**
 * The waiting bubble before the first word of a reply. `retrying` is set when
 * the provider hiccuped on something transient and the server is already on
 * its next attempt (llm-retry.ts): the label then says so, calmly, instead of
 * leaving a spinner that looks stuck. Nothing for the user to do either way.
 */
export function ChatTyping({ retrying = false }: { retrying?: boolean }) {
  const t = useT();
  return (
    <div className="flex justify-start">
      <div className="inline-flex max-w-[88%] items-center rounded-2xl rounded-bl-sm border border-border bg-surface px-4 py-2.5">
        <DolphinLoader size={30} label={retrying ? t.chat.retrying : t.chat.writing} />
      </div>
    </div>
  );
}

/**
 * The reply while it is being written. A plain preview bubble, not the
 * featured ChatResultPanel: until the text is complete there is nothing
 * sensible to copy or save yet, and offering the affordances early is exactly
 * what made it unclear whether a prompt was finished.
 *
 * Two things make the writing readable. The text is revealed through
 * useSmoothStream rather than painted per provider chunk, so it flows instead
 * of landing in blocks. And "Schreibt…" stays visible in the bubble's own
 * footer for as long as anything is still being written, so "still going" and
 * "done" are never ambiguous, the footer's disappearance (and the result panel
 * taking over) is the signal that it's safe to copy.
 *
 * `onRevealed` fires once the stream has closed AND the reveal has caught up
 * with it; the caller commits the message then, not when the stream closed.
 */
export function ChatStreamingReply({
  text: raw,
  complete,
  onRevealed,
}: {
  /** Raw accumulated text received so far. */
  text: string;
  /** Whether the stream has closed (no more text is coming). */
  complete: boolean;
  /** Called with the full text once it has been written out. */
  onRevealed: (text: string) => void;
}) {
  const t = useT();
  const { text, settled } = useSmoothStream(raw);

  useEffect(() => {
    if (complete && settled) onRevealed(raw);
  }, [complete, settled, raw, onRevealed]);

  return (
    <div className="flex justify-start">
      <div className="w-full max-w-[88%] rounded-2xl rounded-bl-sm border border-border bg-surface px-4 py-3 text-[13.5px] leading-relaxed text-foreground/85">
        <MarkdownMessage content={text} />
        <div className="mt-2.5 flex items-center">
          <DolphinLoader size={22} label={t.chat.writing} />
        </div>
      </div>
    </div>
  );
}

/**
 * The end of a turn: Finn, celebrating, right below the finished result.
 *
 * This exists because "is it done yet?" had no answer, a long prompt just
 * stopped growing at some point and you had to guess whether it was safe to
 * copy. A marker that can only appear after the last character is written
 * answers it without a spinner, a progress bar or a timer.
 *
 * The celebration is carried by the artwork plus a one-off entrance, then it
 * settles into the calm `float` loop rather than Finn's looping `cheer`: this
 * stays on screen for as long as you're reading the prompt, and a mascot
 * bouncing beside a document you're trying to read is exactly the "hectic"
 * DESIGN.md rules out.
 */
export function ChatFinishedMarker() {
  const t = useT();
  const reduce = useReducedMotion() ?? false;

  return (
    // Deliberately no role="status". This used to rely on the transcript being
    // a live region itself, which it no longer is (QA finding A-1: announcing a
    // reply as it streamed in was unusable noise). The "done" announcement now
    // comes from the single dedicated status line in chat.tsx, so a live region
    // here would only duplicate it — and compete with the persist warning's.
    <m.div
      initial={reduce ? false : { opacity: 0, y: 12, scale: 0.85 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.55, ease: [0.34, 1.56, 0.64, 1] }}
      className="flex items-center justify-center gap-2.5 pt-1"
    >
      <AnimatedMascot state="celebrating" size={40} motion="float" />
      <span className="text-[13px] text-secondary">{t.chat.finished}</span>
    </m.div>
  );
}
