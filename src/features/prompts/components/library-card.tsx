"use client";

import { HoverPrefetchLink } from "@/shared/ui/hover-prefetch-link";
import { FolderKanban, Sparkles, Clock, Star } from "lucide-react";
import { cn, relativeTime } from "@/shared/lib/utils";
import type { LibraryItem } from "@/features/prompts/hooks/use-library-filter";
import { useLocale, useT } from "@/shared/i18n/provider";
import { fmt, plural } from "@/shared/i18n/format";
import { LOCALE_TAGS, type Locale } from "@/shared/i18n/locales";
import type { Messages } from "@/shared/i18n/messages/de";

// Split out of library-browser.tsx: purely presentational, one project's
// card, agnostic to how the list was filtered or how favorites are persisted.

// What lives in this workspace, compact: "2 Chats · 3 Prompts". A project
// without either is simply young, not defective.
function workspaceMeta(it: LibraryItem, m: Messages["library"], locale: Locale): string {
  const parts = [
    it.chatCount > 0 ? plural(m.chats, it.chatCount, locale) : null,
    it.savedPromptCount > 0 ? plural(m.prompts, it.savedPromptCount, locale) : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : m.fresh;
}

export function LibraryCard({
  item,
  isFavorite,
  onToggleFavorite,
}: {
  item: LibraryItem;
  isFavorite: boolean;
  onToggleFavorite: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  return (
    <div className="card-surface relative h-full p-5 flex flex-col hover:border-border-strong transition-colors">
      {/* Full-card click target; the star sits above it via z-10. */}
      <HoverPrefetchLink
        href={`/projects/${item.id}`}
        aria-label={fmt(t.library.open, { name: item.name })}
        className="absolute inset-0 rounded-xl"
      />
      <div className="flex items-start justify-between mb-3">
        <div className="h-9 w-9 rounded-lg bg-surface border border-border flex items-center justify-center">
          <FolderKanban className="h-4 w-4 text-foreground" strokeWidth={1.8} />
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onToggleFavorite();
          }}
          aria-pressed={isFavorite}
          aria-label={isFavorite ? t.library.unfavorite : t.library.favorite}
          className="touch-hit relative z-10 -mr-1 -mt-1 h-8 w-8 rounded-lg flex items-center justify-center text-tertiary hover:text-warning hover:bg-surface-hover transition-colors active:scale-90"
        >
          <Star
            className={cn(
              "h-4 w-4 transition-colors",
              isFavorite && "fill-warning text-warning"
            )}
            strokeWidth={1.8}
          />
        </button>
      </div>

      {/* Name leads, this is a workspace you enter, not a record. */}
      <h2 className="text-[16px] font-semibold tracking-tight text-foreground mb-2 line-clamp-1">
        {item.name}
      </h2>

      {/* Workspace-Meta + freshness, supporting metadata in the footer:
          what lives inside (chats, saved prompts). */}
      <div className="mt-auto flex items-center justify-between text-[12px] text-muted-foreground pt-3 border-t border-border">
        <span className="inline-flex items-center gap-1.5">
          <Sparkles className="h-3 w-3" />
          {workspaceMeta(item, t.library, locale)}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Clock className="h-3 w-3" />
          {relativeTime(item.updatedAt, LOCALE_TAGS[locale].intl, t.time.justNow)}
        </span>
      </div>
    </div>
  );
}
