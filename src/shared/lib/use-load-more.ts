"use client";

import "client-only";

import { useRef, useState } from "react";
import { splitAtLimit } from "@/shared/lib/chat-limits";
import { captureError } from "@/shared/lib/observability";

/**
 * Loads the next page of a list whose first page the server delivered. `read` fetches the rows `from` to `to` (inclusive),
 * `null` stands for a read error. One row more than a page is read, so it is known whether something is still missing.
 */
export function useLoadMore<T>({
  loaded,
  hasMore,
  pageSize,
  read,
  onRows,
}: {
  /** How many rows of the list have been read and still exist: the next page begins there. */
  loaded: number;
  /** What the server knew about its first page. */
  hasMore: boolean;
  pageSize: number;
  read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>;
  onRows: (rows: T[]) => void;
}) {
  const [left, setLeft] = useState<boolean | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const busy = useRef(false);

  async function loadMore() {
    if (busy.current) return;
    busy.current = true;
    setState("loading");
    try {
      const { data, error } = await read(loaded, loaded + pageSize);
      if (error || !data) throw error ?? new Error("no rows");
      const page = splitAtLimit(data, pageSize);
      onRows(page.items);
      setLeft(page.hasMore);
      setState("idle");
    } catch (error) {
      captureError("list.load_more_failed", error);
      setState("failed");
    } finally {
      busy.current = false;
    }
  }

  return { hasMore: left ?? hasMore, state, loadMore };
}

export type LoadMoreState = ReturnType<typeof useLoadMore>;
