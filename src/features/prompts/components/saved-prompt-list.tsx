"use client";

import { useId, useState, type Ref } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Copy, Check, Trash2, FileDown, Pencil, SquarePen } from "lucide-react";
import { createClient } from "@/shared/supabase/client";
import { useToast } from "@/shared/ui/toast";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { useCopyToClipboard } from "@/shared/lib/use-copy-to-clipboard";
import { cn, relativeTime } from "@/shared/lib/utils";
import type { SavedPrompt } from "@/shared/lib/saved-prompts";
import { writeSavedPrompt } from "@/shared/lib/saved-prompt-write";
import type { PlaceholderFill } from "@/shared/lib/placeholders";
import { useLocale, useT } from "@/shared/i18n/provider";
import { fmt } from "@/shared/i18n/format";
import { LOCALE_TAGS } from "@/shared/i18n/locales";
import { PlaceholderForm } from "@/shared/ui/placeholder-form";
import { SharePrompt } from "@/features/prompts/components/share-prompt";
import { PromptReuseBar } from "@/features/prompts/components/prompt-reuse-bar";
import { PromptTextEditor } from "@/features/prompts/components/prompt-text-editor";
import { PromptHistory } from "@/features/prompts/components/prompt-history";
import { PromptRenameField } from "@/features/prompts/components/prompt-rename-field";
import { ScrollPre } from "@/shared/ui/scroll-region";
import { exportPromptPdf } from "@/features/prompts/lib/export-prompt-pdf";
import { useShareStatus } from "@/features/prompts/hooks/use-share-status";
import { useAskedCard } from "@/features/prompts/hooks/use-asked-card";
import { useOlderPrompts, type OlderPrompts } from "@/features/prompts/hooks/use-older-prompts";
import { LoadMore } from "@/shared/ui/load-more";

/** A saved prompt in the list, with the project in which a new chat takes it as a starting point. */
export type ListedPrompt = SavedPrompt & { projectId?: string | null };

/** The database's order. Equal times keep their place. */
const newestFirst = (list: ListedPrompt[]) =>
  [...list].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

// The list of saved prompts, newest first. Collapsed only the title stands (from the first line when saving, renamable), unfolded
// the text with copy, rename, edit text, PDF and delete, below that reuse, history and sharing. Writing goes through the browser
// client under RLS and additionally `user_id`; a new text becomes the next version in the database (migration 0061), the history
// lives in prompt-history.tsx.
export function SavedPromptList({
  prompts,
  userId,
  older = { hasMore: false, rowsRead: prompts.length },
  heading = "h3",
  asked,
}: {
  prompts: ListedPrompt[];
  /** Owner, for the explicit user_id next to RLS (defense in depth). */
  userId: string;
  /** For a capped list: what is missing. Without it the list counts as whole. */
  older?: OlderPrompts;
  /** Level of the prompt titles, one below the heading the page puts above the list. */
  heading?: "h2" | "h3";
  /** The prompt to unfold and scroll to, and what to do once that has happened. */
  asked?: { id: string; onOpened: () => void };
}) {
  const t = useT();
  const [items, setItems] = useState(prompts);
  // The page delivers an asked-for prompt along with its newest ones. If the list already stands, it is added here. It lies outside
  // the pages read so far and must not move the place where the next one begins.
  const [added, setAdded] = useState(0);
  const missing = asked && !items.some((p) => p.id === asked.id) && prompts.find((p) => p.id === asked.id);
  if (missing) {
    setItems(newestFirst([...items, missing]));
    setAdded(added + 1);
  }
  const more = useOlderPrompts({
    older,
    shown: items.length - added,
    userId,
    onPrompts: (next) =>
      setItems((list) => newestFirst([...list, ...next.filter((p) => !list.some((shown) => shown.id === p.id))])),
  });

  // Delete and rename act at once and hand back their undo; a deleted prompt returns to its place.
  const removeAt = (id: string) => {
    let removed: { item: ListedPrompt; index: number } | null = null;
    setItems((list) => {
      const index = list.findIndex((it) => it.id === id);
      if (index === -1) return list;
      removed = { item: list[index], index };
      return list.filter((it) => it.id !== id);
    });
    return () => {
      const r = removed as { item: ListedPrompt; index: number } | null;
      if (!r) return;
      setItems((list) => {
        const next = list.slice();
        next.splice(Math.min(r.index, next.length), 0, r.item);
        return next;
      });
    };
  };

  // Edit and restore set the text only once it is written (the history then reloads).
  const changeText = (id: string, content: string) =>
    setItems((list) => list.map((it) => (it.id === id ? { ...it, content } : it)));

  const renameTo = (id: string, title: string) => {
    let previous: string | null = null;
    setItems((list) =>
      list.map((it) => {
        if (it.id !== id) return it;
        previous = it.title;
        return { ...it, title };
      })
    );
    return () => {
      const p = previous as string | null;
      if (p === null) return;
      setItems((list) => list.map((it) => (it.id === id ? { ...it, title: p } : it)));
    };
  };

  return (
    <>
      <ul className="space-y-2">
        {items.map((p) => (
          <li key={p.id}>
            <SavedPromptCard
              prompt={p}
              userId={userId}
              heading={heading}
              onDelete={() => removeAt(p.id)}
              onRename={(title) => renameTo(p.id, title)}
              onTextChange={(content) => changeText(p.id, content)}
              onOpened={asked?.id === p.id ? asked.onOpened : undefined}
            />
          </li>
        ))}
      </ul>
      <LoadMore more={more} note={fmt(t.pages.results.newest, { count: items.length })} />
    </>
  );
}

// Heading wraps the button (the WAI accordion pattern), not the other way round: a heading inside a <button> is invalid HTML and
// loses its role for screen readers.
function PromptTitle({
  as: As,
  title,
  open,
  panelId,
  onToggle,
  ref,
}: {
  as: "h2" | "h3";
  title: string;
  open: boolean;
  panelId: string;
  onToggle: () => void;
  ref: Ref<HTMLButtonElement>;
}) {
  return (
    <As>
      <button
        ref={ref}
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full min-w-0 scroll-mt-20 items-center gap-2.5 px-4 py-3 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50"
      >
        <ChevronRight
          className={cn(
            "h-4 w-4 shrink-0 text-tertiary transition-transform duration-150",
            open && "rotate-90"
          )}
          strokeWidth={2}
        />
        <span className="truncate text-[14px] font-medium text-foreground">
          {title}
        </span>
      </button>
    </As>
  );
}

function SavedPromptCard({
  prompt,
  userId,
  heading,
  onDelete,
  onRename,
  onTextChange,
  onOpened,
}: {
  prompt: ListedPrompt;
  userId: string;
  heading: "h2" | "h3";
  /** Applies the removal immediately and returns the undo for a failed write. */
  onDelete: () => () => void;
  /** Applies the new title immediately and returns the undo for a failed write. */
  onRename: (title: string) => () => void;
  /** Sets a new text (edited or restored) once it is written. */
  onTextChange: (content: string) => void;
  /** Set while the address asks for this card (use-asked-card.ts). */
  onOpened?: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const { toast } = useToast();
  const { copied, copy } = useCopyToClipboard();
  const panelId = useId();
  const { open, setOpen, titleRef } = useAskedCard(onOpened);
  const [renaming, setRenaming] = useState(false);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(prompt.title);
  // What stands in the placeholder form goes along with the export.
  const [fill, setFill] = useState<PlaceholderFill>();
  // Delete asks first, as with project, file and memory.
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Whether the prompt is shared: loaded once per unfolding, the same state for sharing, renaming, editing and history.
  const { share, setShare, reload: reloadShare } = useShareStatus(prompt.id, open);

  function cancelRename() {
    setTitle(prompt.title);
    setRenaming(false);
  }

  // Rename and delete are optimistic: the list changes at once, an error takes it back and says so. The field has already trimmed the
  // title and, if the prompt may be shared, checked it (prompt-rename-field.tsx).
  async function rename(next: string) {
    setRenaming(false);
    const undo = onRename(next);

    // Only the title changes. The text stays as it stands in the row, even if the card shows an older one.
    const written = await writeSavedPrompt(createClient(), { id: prompt.id, userId, patch: { title: next } });
    if (written.status !== "written") {
      // Title back, but reopen the field with what was typed so an error doesn't cost the input.
      undo();
      setTitle(next);
      setRenaming(true);
      toast({ title: t.prompts.renameFailed, description: t.prompts.tryAgain, variant: "error" });
      return;
    }
    if (written.prompt !== prompt.content) onTextChange(written.prompt);
    router.refresh();
  }

  async function remove() {
    const undo = onDelete();
    const supabase = createClient();
    const { error } = await supabase
      .from("saved_prompts")
      .delete()
      .eq("id", prompt.id)
      .eq("user_id", userId);
    if (error) {
      undo();
      toast({
        title: t.prompts.deleteFailed,
        description: t.prompts.deleteFailedBody,
        variant: "error",
      });
      return;
    }
    toast({ title: t.prompts.deleted, variant: "success" });
    router.refresh();
  }

  return (
    <article
      className={cn(
        "overflow-hidden rounded-xl border bg-surface transition-colors",
        open ? "border-border-strong" : "border-border hover:border-border-strong"
      )}
    >
      {renaming ? (
        <PromptRenameField
          current={prompt.title}
          value={title}
          share={share}
          onChange={setTitle}
          onRename={(next) => void rename(next)}
          onCancel={cancelRename}
        />
      ) : (
        <PromptTitle ref={titleRef} as={heading} title={prompt.title} open={open} panelId={panelId} onToggle={() => setOpen((v) => !v)} />
      )}

      {open && (
        <div id={panelId} className="border-t border-border">
          {editing ? (
            <PromptTextEditor
              promptId={prompt.id}
              userId={userId}
              title={prompt.title}
              content={prompt.content}
              share={share}
              onSaved={onTextChange}
              onClose={() => setEditing(false)}
            />
          ) : (
            <ScrollPre label={prompt.title} className="max-h-[420px] overflow-auto whitespace-pre-wrap px-4 py-3 font-mono text-[12.5px] leading-relaxed text-foreground/85 focus-visible:ring-inset">
              {prompt.content}
            </ScrollPre>
          )}
          {/* The same form as in the chat. Copy in the bar below still takes the stored text, the filled-in version is copied by the form's button. */}
          <PlaceholderForm
            prompt={prompt.content}
            hint={t.chat.fill.hintSaved}
            onFillChange={setFill}
            className="md:px-4"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2">
            <span className="px-1 text-[12px] text-tertiary">
              {fmt(t.prompts.savedAgo, {
                time: relativeTime(prompt.createdAt, LOCALE_TAGS[locale].intl, t.time.justNow),
              })}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => copy(prompt.content)}
                className="inline-flex items-center gap-1.5 rounded-md bg-accent-subtle px-2.5 py-1 text-[12.5px] font-medium text-accent-text transition-colors hover:bg-accent/15"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-success" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copied ? t.common.copied : t.common.copy}
              </button>
              <button
                type="button"
                onClick={() => setRenaming(true)}
                aria-label={fmt(t.prompts.renameLabel, { title: prompt.title })}
                title={t.common.rename}
                className="inline-flex items-center justify-center rounded-md p-1.5 text-tertiary transition-colors hover:bg-surface-hover hover:text-foreground"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setEditing(true)}
                disabled={editing}
                aria-label={fmt(t.prompts.edit.label, { title: prompt.title })}
                title={t.prompts.edit.open}
                className="inline-flex items-center justify-center rounded-md p-1.5 text-tertiary transition-colors hover:bg-surface-hover hover:text-foreground disabled:opacity-50"
              >
                <SquarePen className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void exportPromptPdf(prompt, t, toast)}
                aria-label={t.prompts.exportPdf}
                title={t.prompts.exportPdf}
                className="inline-flex items-center justify-center rounded-md p-1.5 text-tertiary transition-colors hover:bg-surface-hover hover:text-foreground"
              >
                <FileDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                aria-label={t.prompts.deleteLabel}
                title={t.common.delete}
                className="inline-flex items-center justify-center rounded-md p-1.5 text-tertiary transition-colors hover:bg-surface-hover hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <PromptReuseBar
            promptId={prompt.id}
            title={prompt.title}
            content={prompt.content}
            projectId={prompt.projectId}
            fill={fill}
          />
          <PromptHistory
            promptId={prompt.id}
            userId={userId}
            content={prompt.content}
            share={share}
            onRestored={onTextChange}
          />
          {/* Sharing by link (migration 0057): only after a confirmation, revocable. */}
          <SharePrompt
            promptId={prompt.id}
            title={prompt.title}
            content={prompt.content}
            share={share}
            onShareChange={setShare}
            onReload={reloadShare}
          />
        </div>
      )}

      {/* No spinner: after the confirmation the card disappears from the list at once, so nothing remains that could spin. */}
      <ConfirmDialog
        open={confirmingDelete}
        title={t.prompts.deleteConfirmTitle}
        description={fmt(t.prompts.deleteConfirmBody, { title: prompt.title })}
        confirmLabel={t.prompts.deleteConfirm}
        busyLabel={t.common.deleting}
        onConfirm={() => {
          setConfirmingDelete(false);
          void remove();
        }}
        onCancel={() => setConfirmingDelete(false)}
      />
    </article>
  );
}
