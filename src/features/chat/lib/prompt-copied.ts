"use client";

import { createContext, useContext } from "react";

// Tells the result panel that the prompt was just copied (Finn celebrates briefly, chat-result-panel.tsx). Outside a panel (older
// replies, help) the value is null and copying stays silent.
export const PromptCopiedContext = createContext<(() => void) | null>(null);

export function usePromptCopied(): () => void {
  const notify = useContext(PromptCopiedContext);
  return () => notify?.();
}
