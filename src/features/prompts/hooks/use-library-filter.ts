"use client";

import "client-only";

import { useEffect, useMemo, useState } from "react";
import { rankMatches } from "@/shared/lib/fuzzy-match";

// Split out of library-browser.tsx: search, filter, and pagination are one
// self-contained concern (derive `visible` from items + query + filter +
// favorites, then window it), independent from the favorites mutation and
// from how a single result renders.

export type LibraryItem = {
  id: string;
  name: string;
  updatedAt: string; // ISO, drives the "recently used" filter and the footer's relative time
  savedPromptCount: number; // prompts kept in this project's Ergebnisse
  chatCount: number; // conversations living inside this workspace
  isFavorite: boolean;
};

// Labels in the dictionary (t.library.filter*), only the keys here.
export const FILTERS = [{ key: "all" }, { key: "favorites" }, { key: "recent" }] as const;

export type FilterKey = (typeof FILTERS)[number]["key"];

const RECENT_MS = 7 * 24 * 60 * 60 * 1000;

// Projects load in one server-side shot (no server-side pagination yet, the
// list is one row per project, not per generation, so it stays small for a
// long time). This just caps how much of it renders as DOM at once, so the
// page doesn't start paying render cost as project counts grow into the
// hundreds. Bump/replace with real server pagination if that day ever comes.
const PAGE_SIZE = 24;

export function useLibraryFilter(items: LibraryItem[], favorites: Set<string>) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const visible = useMemo(() => {
    const now = Date.now();
    const filtered = items.filter((it) => {
      if (filter === "favorites") {
        if (!favorites.has(it.id)) return false;
      } else if (filter === "recent") {
        if (now - new Date(it.updatedAt).getTime() > RECENT_MS) return false;
      }
      return true;
    });
    return rankMatches(filtered, query, (it) => it.name);
  }, [items, query, filter, favorites]);

  // A changed search/filter invalidates whatever page you'd scrolled to,
  // land back on the first page of the new result set instead of showing an
  // arbitrary slice (or nothing, if the new set is shorter than the old offset).
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [query, filter]);

  const visiblePage = visible.slice(0, visibleCount);

  return {
    query,
    setQuery,
    filter,
    setFilter,
    visiblePage,
    visibleTotal: visible.length,
    hasMore: visible.length > visibleCount,
    loadMore: () => setVisibleCount((c) => c + PAGE_SIZE),
  };
}
