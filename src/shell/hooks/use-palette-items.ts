"use client";

import "client-only";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/shared/supabase/client";
import { captureError } from "@/shared/lib/observability";
import { LIST_LOAD_LIMIT, SAVED_PROMPTS_LOAD_LIMIT } from "@/shared/lib/chat-limits";
import { likePattern, needsSieve } from "@/shared/lib/like-pattern";
import { storableText } from "@/shared/lib/storable-text";

type PaletteProject = { id: string; name: string };
type PaletteChat = { id: string; title: string; project_id: string | null };
/** Without a title if the row carries none. */
type PalettePrompt = { id: string; title: string | null };
type Items = { projects: PaletteProject[]; chats: PaletteChat[]; prompts: PalettePrompt[] };
/** `null` stands for a list that could not be read. */
type Answer = { [K in keyof Items]: Items[K] | null } & { error: unknown };

const NONE: Items = { projects: [], chats: [], prompts: [] };
const unread = (error: unknown): Answer => ({ projects: null, chats: null, prompts: null, error });

/** Pause after the last keystroke before the database is asked. */
export const SEARCH_DELAY_MS = 200;
/** Names and titles are shorter than this, so nothing is lost by cutting a pasted text. */
const MAX_SEARCH_CHARS = 200;
/** A star matches any character in the database, so more rows are read for the palette to sieve. */
const SIEVE_ROWS = 500;

/**
 * The account's newest projects, chats and saved prompts, or those whose name contains `needle`. One query per table and column,
 * the search text only ever as the value of `ilike`. Of a prompt only the title is read, never the text.
 */
async function readItems(needle = ""): Promise<Answer> {
  const supabase = createClient();
  // The session in the browser is enough here: RLS decides what is readable, `user_id` only narrows it once more.
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) return unread(new Error("no session"));

  const limitOr = (limit: number) => (needsSieve(needle) ? SIEVE_ROWS : limit);
  let projects = supabase.from("projects").select("id, name").eq("user_id", userId);
  let chats = supabase.from("conversations").select("id, title, project_id").eq("user_id", userId);
  let prompts = supabase.from("saved_prompts").select("id, title:outputs->>title").eq("user_id", userId);
  if (needle) {
    projects = projects.ilike("name", likePattern(needle));
    chats = chats.ilike("title", likePattern(needle));
    prompts = prompts.ilike("outputs->>title", likePattern(needle));
  }
  const [p, c, s] = await Promise.all([
    projects.order("updated_at", { ascending: false }).limit(limitOr(LIST_LOAD_LIMIT)),
    chats.order("updated_at", { ascending: false }).limit(limitOr(LIST_LOAD_LIMIT)),
    prompts.order("created_at", { ascending: false }).limit(limitOr(SAVED_PROMPTS_LOAD_LIMIT)),
  ]);
  return { projects: p.data, chats: c.data, prompts: s.data, error: p.error ?? c.error ?? s.error };
}

/** `extra` behind `rows`, without what already stands there. */
function append<T extends { id: string }>(rows: T[], extra: T[]): T[] {
  const known = new Set(rows.map((row) => row.id));
  return [...rows, ...extra.filter((row) => !known.has(row.id))];
}

/**
 * Chats, projects and saved prompts for the command palette: the newest of each on opening, as many as their list page shows, and
 * while something is typed also the older ones whose name contains it. The list pages point to this search for everything beyond their own limit. The caller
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
      .catch(unread)
      .then(({ projects, chats, prompts, error }) => {
        if (cancelled) return;
        setNewest((previous) => ({
          projects: projects ?? previous.projects,
          chats: chats ?? previous.chats,
          prompts: prompts ?? previous.prompts,
        }));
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
        .catch(unread)
        .then(({ projects, chats, prompts, error }) => {
          if (cancelled) return;
          // Earlier answers stay until the palette closes: the database knows no typos, so "promt" would otherwise take away the
          // old chat that "prom" has just brought.
          setFound((earlier) => ({
            projects: append(projects ?? [], earlier.projects),
            chats: append(chats ?? [], earlier.chats),
            prompts: append(prompts ?? [], earlier.prompts),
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
    return {
      projects: append(newest.projects, extra.projects),
      chats: append(newest.chats, extra.chats),
      prompts: append(newest.prompts, extra.prompts),
    };
  }, [newest, found, needle]);

  const answer = answered?.needle === needle ? answered : null;
  return { ...items, searching: Boolean(needle) && !answer, searchFailed: answer?.failed ?? false };
}
