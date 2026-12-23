"use client";

import "client-only";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/shared/supabase/client";
import { captureError } from "@/shared/lib/observability";
import { LIST_LOAD_LIMIT } from "@/shared/lib/chat-limits";
import { likePattern, needsSieve } from "@/shared/lib/like-pattern";
import { storableText } from "@/shared/lib/storable-text";

type PaletteProject = { id: string; name: string };
type PaletteChat = { id: string; title: string; project_id: string | null };
type Items = { projects: PaletteProject[]; chats: PaletteChat[] };

const NONE: Items = { projects: [], chats: [] };

/** Pause after the last keystroke before the database is asked. */
export const SEARCH_DELAY_MS = 200;
/** Names and titles are shorter than this, so nothing is lost by cutting a pasted text. */
const MAX_SEARCH_CHARS = 200;
/** A star matches any character in the database, so more rows are read for the palette to sieve. */
const SIEVE_ROWS = 500;

/**
 * The account's newest projects and chats, or those whose name contains `needle`. One query per table and column, the search
 * text only ever as the value of `ilike`. `null` stands for a list that could not be read.
 */
async function readItems(needle = ""): Promise<{ [K in keyof Items]: Items[K] | null } & { error: unknown }> {
  const supabase = createClient();
  // The session in the browser is enough here: RLS decides what is readable, `user_id` only narrows it once more.
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) return { projects: null, chats: null, error: new Error("no session") };

  const limit = needsSieve(needle) ? SIEVE_ROWS : LIST_LOAD_LIMIT;
  let projects = supabase.from("projects").select("id, name").eq("user_id", userId);
  let chats = supabase.from("conversations").select("id, title, project_id").eq("user_id", userId);
  if (needle) {
    projects = projects.ilike("name", likePattern(needle));
    chats = chats.ilike("title", likePattern(needle));
  }
  const [p, c] = await Promise.all([
    projects.order("updated_at", { ascending: false }).limit(limit),
    chats.order("updated_at", { ascending: false }).limit(limit),
  ]);
  return { projects: p.data, chats: c.data, error: p.error ?? c.error };
}

/** `extra` behind `rows`, without what already stands there. */
function append<T extends { id: string }>(rows: T[], extra: T[]): T[] {
  const known = new Set(rows.map((row) => row.id));
  return [...rows, ...extra.filter((row) => !known.has(row.id))];
}

/**
 * Chats and projects for the command palette: the newest LIST_LOAD_LIMIT of each on opening, and while something is typed also
 * the older ones whose name contains it. The list pages point to this search for everything beyond their own limit. The caller
 * still filters by the text itself.
 */
export function usePaletteItems(open: boolean, query: string) {
  const [newest, setNewest] = useState<Items>(NONE);
  const [found, setFound] = useState<Items>(NONE);
  const [answered, setAnswered] = useState<{ needle: string; failed: boolean } | null>(null);
  // A pasted text can carry characters the database rejects.
  const needle = storableText(query.trim().slice(0, MAX_SEARCH_CHARS));

  // Read anew on every open: the palette stays mounted across page changes, a once-loaded state knows nothing of what was
  // created, renamed or deleted afterwards. The previous list stays until the new one is there, after a read error beyond that
  // too; the page commands need none.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setFound(NONE);
    setAnswered(null);
    void readItems()
      .catch((error: unknown) => ({ projects: null, chats: null, error }))
      .then(({ projects, chats, error }) => {
        if (cancelled) return;
        setNewest((previous) => ({ projects: projects ?? previous.projects, chats: chats ?? previous.chats }));
        if (error) captureError("palette.load_failed", error);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !needle) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void readItems(needle)
        .catch((error: unknown) => ({ projects: null, chats: null, error }))
        .then(({ projects, chats, error }) => {
          if (cancelled) return;
          // Earlier answers stay until the palette closes: the database knows no typos, so "promt" would otherwise take away the
          // old chat that "prom" has just brought.
          setFound((earlier) => ({
            projects: append(projects ?? [], earlier.projects),
            chats: append(chats ?? [], earlier.chats),
          }));
          setAnswered({ needle, failed: Boolean(error) });
          if (error) captureError("palette.search_failed", error);
        });
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, needle]);

  const items = useMemo(() => {
    const extra = needle ? found : NONE;
    return { projects: append(newest.projects, extra.projects), chats: append(newest.chats, extra.chats) };
  }, [newest, found, needle]);

  const answer = answered?.needle === needle ? answered : null;
  return { ...items, searching: Boolean(needle) && !answer, searchFailed: answer?.failed ?? false };
}
