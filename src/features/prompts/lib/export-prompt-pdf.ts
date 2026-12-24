import type { Messages } from "@/shared/i18n/messages/de";
import type { SavedPrompt } from "@/shared/lib/saved-prompts";
import type { useToast } from "@/shared/ui/toast";

/** Saves the PDF, then says when it couldn't show every character. jsPDF loads only on the click (pdf-export.ts). */
export async function exportPromptPdf(prompt: SavedPrompt, t: Messages, toast: ReturnType<typeof useToast>["toast"]) {
  const { downloadMarkdownAsPdf } = await import("@/features/prompts/lib/pdf-export");
  const notice = await downloadMarkdownAsPdf(`${prompt.title}.pdf`, prompt.title, prompt.content);
  if (!notice) return;
  toast({
    title: t.prompts.pdfIncomplete,
    description: notice === "fontUnavailable" ? t.prompts.pdfFontUnavailable : t.prompts.pdfMissingCharacters,
    variant: "error",
  });
}
