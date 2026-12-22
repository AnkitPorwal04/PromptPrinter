import { cutText } from "@/shared/lib/storable-text";

/** A short, single-line title derived from the opening message. */
export function deriveTitle(text: string): string {
  const clean = text.trim().replace(/\s+/g, " ");
  if (!clean) return "Neuer Chat";
  return clean.length > 60 ? `${cutText(clean, 57)}…` : clean;
}
