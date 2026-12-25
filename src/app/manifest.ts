import type { MetadataRoute } from "next";
import { LIGHT_THEME_COLOR } from "@/shared/lib/theme-colors";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PromptPrinter",
    short_name: "PromptPrinter",
    id: "/chats/new",
    start_url: "/chats/new",
    scope: "/",
    display: "standalone",
    theme_color: LIGHT_THEME_COLOR,
    // The light --background token in globals.css (205 60% 95%).
    background_color: "#ebf4fa",
    icons: [
      { src: "/icons/promptprinter-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/promptprinter-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/promptprinter-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
