import { renderSocialCard, SOCIAL_CARD_SIZE } from "@/features/marketing/lib/social-card-image";

// The card runs on the edge runtime: the Node build of @vercel/og looks for its font and its WASM through
// path.join(import.meta.url, …), which on Windows turns the file:// address into an invalid one, and `next build` aborts at
// prerendering with "Invalid URL".
export const runtime = "edge";

// The start page's card when sharing. Next itself enters it into the root layout's OpenGraph and Twitter data, with a checksum in
// the address. That depends only on this file: if only the look in social-card-image.tsx changes, the address stays, and whoever
// caches images by address shows the old one longer.
export const alt = "PromptPrinter, from your idea to the finished prompt";
export const size = SOCIAL_CARD_SIZE;
export const contentType = "image/png";

export default function OpengraphImage() {
  return renderSocialCard({
    label: "Open Source",
    title: { lead: "From your idea\u00a0", highlight: "to the finished prompt." },
  });
}
