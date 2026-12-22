"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Check, Copy, PenLine } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { fillPlaceholders, findPlaceholders, type PlaceholderFill } from "@/shared/lib/placeholders";
import { ScrollPre } from "@/shared/ui/scroll-region";
import { cn } from "@/shared/lib/utils";
import { useCopyToClipboard } from "@/shared/lib/use-copy-to-clipboard";
import { fmt } from "@/shared/i18n/format";
import { useT } from "@/shared/i18n/provider";

// Fill in the placeholders of a finished prompt directly (#224), in the chat, on saved prompts and on /shared/<token>. The inputs
// stay in the browser: no call, no saving, no <form> that a browser could offer to remember. In the chat only the trial run
// (features/chat/components/prompt-actions.tsx) sends the filled version off, and the default hint says so; where there is no
// trial run, the caller passes its own hint. What is saved stays the prompt with its placeholders.
export function PlaceholderForm({
  prompt,
  onFilledChange,
  onFillChange,
  hint,
  className,
}: {
  prompt: string;
  /** The filled version as soon as something is entered, otherwise null (for "Open in ChatGPT" and the trial run). */
  onFilledChange?: (filled: string | null) => void;
  /** Inputs and "No placeholder" as data, for the export (shared/lib/prompt-export.ts). */
  onFillChange?: (fill: PlaceholderFill) => void;
  /** Replaces the hint above the fields; the default names the chat's trial run. */
  hint?: string;
  /** Border and spacing of the frame, matching the surface the form stands in. */
  className?: string;
}) {
  const t = useT();
  const baseId = useId();
  const placeholders = useMemo(() => findPlaceholders(prompt), [prompt]);
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const { copied, failed, copy } = useCopyToClipboard();
  const filled = useMemo(() => fillPlaceholders(prompt, values, skipped), [prompt, values, skipped]);
  const anythingTyped = placeholders.some((p) => !skipped.has(p.key) && (Object.hasOwn(values, p.key) ? values[p.key] : "").trim() !== "");
  useEffect(() => {
    onFilledChange?.(anythingTyped ? filled : null);
  }, [anythingTyped, filled, onFilledChange]);
  useEffect(() => {
    onFillChange?.({ values, skipped });
  }, [values, skipped, onFillChange]);

  if (placeholders.length === 0) return null;

  const toggleSkip = (key: string) =>
    setSkipped((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <div className={cn("border-t border-border px-3 py-2 md:px-7", className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={`${baseId}-panel`}
        className="inline-flex h-11 items-center gap-2 rounded-md px-1 text-[13px] font-medium text-accent-text transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <PenLine className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
        {fmt(t.chat.fill.open, { count: placeholders.length })}
      </button>

      {open && (
        <div id={`${baseId}-panel`} role="group" aria-label={t.chat.fill.title} className="pb-3 pt-1">
          <p className="text-[12px] leading-relaxed text-secondary">{hint ?? t.chat.fill.hint}</p>
          <div className="mt-3 space-y-3">
            {placeholders.map((p, i) => {
              const inputId = `${baseId}-${i}`;
              const off = skipped.has(p.key);
              return (
                <div key={p.key}>
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor={inputId} className="text-[13px] font-medium text-foreground/85">
                      {p.label}
                    </label>
                    <button
                      type="button"
                      onClick={() => toggleSkip(p.key)}
                      aria-pressed={off}
                      aria-label={fmt(t.chat.fill.skipLabel, { name: p.label })}
                      className="touch-hit-y relative shrink-0 whitespace-nowrap rounded-md px-1.5 text-[12px] text-secondary underline-offset-2 transition-colors hover:text-foreground aria-pressed:text-foreground aria-pressed:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      {t.chat.fill.skip}
                    </button>
                  </div>
                  <Input
                    id={inputId}
                    value={Object.hasOwn(values, p.key) ? values[p.key] : ""}
                    disabled={off}
                    autoComplete="off"
                    onChange={(e) => setValues((prev) => ({ ...prev, [p.key]: e.target.value }))}
                    className="mt-1"
                  />
                </div>
              );
            })}
          </div>

          {anythingTyped && (
            <div className="mt-4">
              <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-tertiary">{t.chat.fill.preview}</p>
              <ScrollPre label={t.chat.fill.preview} className="mt-1.5 max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-surface px-3 py-3 font-mono text-[12.5px] leading-relaxed text-foreground/85">
                {filled}
              </ScrollPre>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button variant="accent" onClick={() => void copy(filled, { quiet: true })}>
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? t.common.copied : t.chat.fill.copy}
            </Button>
            <span className="text-[12px] text-secondary">{t.chat.fill.leftEmpty}</span>
          </div>
          {/* Here instead of the toast: the form also stands on /shared/<token>, without ToastProvider. */}
          <p role="status" className={failed ? "mt-2 text-[12px] text-destructive" : "sr-only"}>
            {failed ? `${t.common.copyFailed}. ${t.common.copyFailedHint}` : ""}
          </p>
        </div>
      )}
    </div>
  );
}
