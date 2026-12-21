import type { Messages } from "@/shared/i18n/messages/de";

/**
 * The message when edit or restore didn't write (shared/lib/saved-prompt-write.ts): changed elsewhere, or failed, under the
 * action's title.
 */
export function writeFailureToast(
  t: Messages,
  status: "changed" | "failed",
  failedTitle: string,
  changedBody: string
): { title: string; description: string; variant: "error" } {
  return status === "changed"
    ? { title: t.prompts.changedElsewhere, description: changedBody, variant: "error" }
    : { title: failedTitle, description: t.prompts.tryAgain, variant: "error" };
}
