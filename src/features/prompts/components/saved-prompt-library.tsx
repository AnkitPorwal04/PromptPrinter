"use client";

import type { ComponentProps } from "react";
import { useSearchParams } from "next/navigation";
import { SavedPromptList } from "@/features/prompts/components/saved-prompt-list";
import { OPEN_PROMPT_PARAM, SAVED_PROMPTS_PATH } from "@/shared/lib/open-prompt";

/**
 * The list on /prompts, which opens the prompt named in the address (shared/lib/open-prompt.ts). Once its card is open the id
 * leaves the address: choosing the same prompt again in the palette is then a new address and opens it again.
 */
export function SavedPromptLibrary(props: Omit<ComponentProps<typeof SavedPromptList>, "asked">) {
  const id = useSearchParams().get(OPEN_PROMPT_PARAM);
  const asked = id ? { id, onOpened: () => window.history.replaceState(null, "", SAVED_PROMPTS_PATH) } : undefined;
  return <SavedPromptList {...props} asked={asked} />;
}
