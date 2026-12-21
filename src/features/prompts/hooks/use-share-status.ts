"use client";

import "client-only";

import { useCallback, useEffect, useState } from "react";
import { fetchShareStatus, type ShareStatus } from "@/shared/lib/prompt-share-status";

/**
 * The share state of a saved prompt, loaded once per unfolded card (shared/lib/prompt-share-status.ts). The sharing bar shows and
 * changes it, edit and restore check against the same state: if someone shares the prompt while the editor is open, the editor
 * knows at once. It loads only once `enabled` holds (the card is open), and anew on every unfolding; a collapsed card asks nothing.
 */
export function useShareStatus(promptId: string, enabled: boolean) {
  const [share, setShare] = useState<ShareStatus>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setShare({ status: "loading" });
    void fetchShareStatus(promptId).then((next) => {
      if (live) setShare(next);
    });
    return () => {
      live = false;
    };
  }, [promptId, enabled, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { share, setShare, reload };
}
