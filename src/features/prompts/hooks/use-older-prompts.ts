"use client";

import "client-only";

import { useState } from "react";
import { createClient } from "@/shared/supabase/client";
import { SAVED_PROMPTS_LOAD_LIMIT } from "@/shared/lib/chat-limits";
import { mapSavedPromptRows } from "@/shared/lib/saved-prompts";
import { useLoadMore } from "@/shared/lib/use-load-more";
import { useT } from "@/shared/i18n/provider";
import type { ListedPrompt } from "@/features/prompts/components/saved-prompt-list";

/** What the page says about the rest of its list. */
export type OlderPrompts = {
  hasMore: boolean;
  /** How many rows the page read. More than it shows if some carry no readable prompt. */
  rowsRead: number;
  /** Only this project's prompts; without it all of the account. */
  projectId?: string;
};

/** Loads older saved prompts, SAVED_PROMPTS_LOAD_LIMIT at a time, and hands them to `onPrompts`. */
export function useOlderPrompts({
  older,
  shown,
  userId,
  onPrompts,
}: {
  older: OlderPrompts;
  shown: number;
  userId: string;
  onPrompts: (prompts: ListedPrompt[]) => void;
}) {
  const t = useT();
  const { projectId } = older;
  // Rows without a readable prompt are not shown but take up a place in the database's order.
  const [unreadable, setUnreadable] = useState(() => older.rowsRead - shown);

  return useLoadMore({
    loaded: shown + unreadable,
    hasMore: older.hasMore,
    pageSize: SAVED_PROMPTS_LOAD_LIMIT,
    read: (from, to) => {
      const query = createClient()
        .from("saved_prompts")
        .select("id, created_at, outputs, project_id")
        .eq("user_id", userId);
      return (projectId ? query.eq("project_id", projectId) : query)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to);
    },
    onRows: (rows) => {
      const projectOf = new Map(rows.map((row) => [row.id, row.project_id]));
      const prompts = mapSavedPromptRows(rows, t.prompts.fallbackTitle).map((p) => ({
        ...p,
        projectId: projectOf.get(p.id) ?? null,
      }));
      setUnreadable((count) => count + rows.length - prompts.length);
      onPrompts(prompts);
    },
  });
}
