"use client";

import "client-only";

import { useState } from "react";

/**
 * Which row of a result list is marked, and so what Enter opens. The marking hangs on the entry, not on the row number: rows that
 * arrive while the query stands may land above it, and Enter must not open something else than a moment before. Without a choice,
 * or if the chosen entry is gone, it is the row that stood first when the query got its first results.
 */
export function useMarkedRow(rows: { id: string }[], query: string) {
  // The chosen row. `null` means: nothing chosen.
  const [chosenId, choose] = useState<string | null>(null);
  const [first, setFirst] = useState<{ query: string; id: string | null }>({ query, id: null });

  const stands = first.query === query && rows.some((row) => row.id === first.id);
  const firstId = stands ? first.id : (rows[0]?.id ?? null);
  if (first.query !== query || first.id !== firstId) setFirst({ query, id: firstId });

  const chosen = rows.findIndex((row) => row.id === chosenId);
  const markedIndex = chosen !== -1 ? chosen : Math.max(rows.findIndex((row) => row.id === firstId), 0);
  return { markedIndex, choose };
}
