"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { memo, useId, useMemo, useState } from "react";
import { useCopyToClipboard } from "@/shared/lib/use-copy-to-clipboard";
import { CopyMoment } from "@/features/chat/components/copy-moment";
import { PromptCheckChip, PromptCheckList } from "@/features/chat/components/prompt-check-note";
import { checkPrompt } from "@/features/chat/lib/prompt-check";
import { normalizeFences } from "@/features/chat/lib/normalize-fences";
import { usePromptCopied } from "@/features/chat/lib/prompt-copied";
import { useT } from "@/shared/i18n/provider";

// Render an assistant reply as real Markdown (headings, lists, bold, tables) instead of raw text. Any fenced block becomes a
// CodeBlock with its own copy button, which is where the paste-ready prompt lives. Fully self-contained: doesn't touch any chat
// state, just the string it's given.
//
// `typed` is what the person wrote themselves in the conversation. Whoever passes it turns on the prompt check at the code blocks
// (#236, #242); while a reply is still being produced it stays off, because half a command is no finding.
//
// `memo`, because ReactMarkdown parses anew on every render and the components below are created anew each time: a re-render would
// remount every code block and lose its state ("Copied", collapsed hint). The same reply therefore means: do nothing.
export const MarkdownMessage = memo(function MarkdownMessage({ content, typed }: { content: string; typed?: string }) {
  return (
    <div className="space-y-2.5">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p className="leading-relaxed">{children}</p>,
          // Every markdown level renders on the same <h3> DOM level, not a
          // level-for-level shift. The old mapping (h1→h2,
          // h2→h3, h3→h4) compounded whatever depth the model happened to
          // pick: a reply opening straight with ### — a common model habit,
          // treating it as "the" section header — landed on h4, skipping
          // both h2 and h3 in the surrounding page (a project chat already
          // has h1 the project name and h2 the chat title before any reply
          // content starts). One fixed level can't erase every skip in every
          // context (a standalone chat has only its own h1 above the reply,
          // so h3 alone still skips h2 there), but it removes the
          // compounding, and it's a straightforward mapping that doesn't need
          // the page context threaded down into a markdown renderer that
          // otherwise has none of it.
          //
          // The three sizes are kept as a purely visual cue for a reply with
          // real nested structure (# Overview / ## Requirements / ###
          // Details) — same semantic level, still visually distinguishable —
          // rather than collapsing to one indistinguishable size.
          h1: ({ children }) => (
            <h3 className="mt-1 text-[16px] font-semibold text-foreground">{children}</h3>
          ),
          h2: ({ children }) => (
            <h3 className="mt-1 text-[15px] font-semibold text-foreground">{children}</h3>
          ),
          h3: ({ children }) => (
            <h3 className="mt-1 text-[14px] font-semibold text-foreground">{children}</h3>
          ),
          h4: ({ children }) => (
            <h3 className="mt-1 text-[14px] font-semibold text-foreground">{children}</h3>
          ),
          h5: ({ children }) => (
            <h3 className="mt-1 text-[14px] font-semibold text-foreground">{children}</h3>
          ),
          h6: ({ children }) => (
            <h3 className="mt-1 text-[14px] font-semibold text-foreground">{children}</h3>
          ),
          ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal space-y-1 pl-5">{children}</ol>,
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
          em: ({ children }) => <em className="italic">{children}</em>,
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="text-accent-text underline underline-offset-2 hover:text-accent-text"
            >
              {children}
            </a>
          ),
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-border pl-3 text-secondary">
              {children}
            </blockquote>
          ),
          hr: () => <hr className="border-border" />,
          table: ({ children }) => (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[12.5px]">{children}</table>
            </div>
          ),
          th: ({ children }) => (
            <th className="border border-border px-2 py-1 text-left font-semibold">{children}</th>
          ),
          td: ({ children }) => <td className="border border-border px-2 py-1">{children}</td>,
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children }) => {
            const text = String(children ?? "");
            const isBlock = (className?.includes("language-") ?? false) || text.includes("\n");
            if (isBlock) {
              return <CodeBlock text={text.replace(/\n$/, "")} typed={typed} />;
            }
            return (
              <code className="rounded bg-accent-subtle px-1.5 py-0.5 font-mono text-[12.5px] text-accent-text">
                {children}
              </code>
            );
          },
        }}
      >
        {/* A fence the model closed on the content line would otherwise stay
            open and end up in the copied prompt (Audit 23.09.2026, F-3). */}
        {normalizeFences(content)}
      </ReactMarkdown>
    </div>
  );
});

// The paste-ready prompt, in a bordered box with its own copy button.
function CodeBlock({ text, typed }: { text: string; typed?: string }) {
  const t = useT();
  const { copied, copy, copyCount } = useCopyToClipboard();
  const promptCopied = usePromptCopied();
  const risks = useMemo(() => (typed === undefined ? [] : checkPrompt(text, typed)), [text, typed]);
  const [noteOpen, setNoteOpen] = useState(true);
  const noteId = useId();

  return (
    // bg-surface, not a fixed bg-black/30: a flat black
    // overlay reads as a subtle deepening on the dark theme it was tuned
    // against, but the same 30% black over the light theme's near-white
    // background produced a flat, off-palette grey box — the one element
    // every visitor is actually here for. --surface is already calibrated
    // per theme (light: a soft light recess, dark: a soft dark one), so this
    // is the same "make it darker/lighter than its surroundings" intent,
    // just through the token that already knows which direction that means.
    <div className="my-2 overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex items-center justify-between border-b border-border px-3 py-2.5 md:py-1.5">
        <span className="font-mono text-[12px] uppercase tracking-[0.08em] text-tertiary">
          {t.chat.promptLabel}
        </span>
        <div className="flex items-center gap-2.5">
          {risks.length > 0 && (
            <PromptCheckChip
              count={risks.length}
              open={noteOpen}
              controlsId={noteId}
              onToggle={() => setNoteOpen((o) => !o)}
            />
          )}
          <button
            type="button"
            onClick={() => {
              void copy(text).then((ok) => {
                if (ok) promptCopied();
              });
            }}
            className="touch-hit-y relative inline-flex items-center gap-1 text-[12px] text-secondary transition-colors hover:text-foreground"
          >
            <CopyMoment copied={copied} copyCount={copyCount} idleLabel={t.chat.copyPrompt} />
          </button>
        </div>
      </div>
      {risks.length > 0 && noteOpen && <PromptCheckList id={noteId} risks={risks} />}
      <pre className="overflow-x-auto whitespace-pre-wrap px-3 py-3 md:px-3.5 font-mono text-[12.5px] leading-relaxed text-foreground/85">
        {text}
      </pre>
    </div>
  );
}
