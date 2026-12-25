import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { MotionShell } from "@/shared/providers/motion-shell";
import { SiteSpeedInsights } from "@/shared/providers/site-speed-insights";
import { FreshDocumentForThirdParties } from "@/shared/providers/fresh-document-for-third-parties";
import { SITE_DESCRIPTION } from "@/shared/lib/site-description";
import { LIGHT_THEME_COLOR, DARK_THEME_COLOR } from "@/shared/lib/theme-colors";
import { siteUrl } from "@/shared/lib/site-url";
import { siteVerification } from "@/shared/lib/site-verification";
import "./globals.css";

const geistSans = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});

// metadataBase is the reference point against which Next resolves every relative address in the metadata, above all the OG image.
// It comes from siteUrl() like sitemap and auth redirects: with a hard-coded domain every shared preview on another installation
// would point there.
const BASE_URL = siteUrl();

export const metadata: Metadata = {
  metadataBase: new URL(BASE_URL),
  // Without a canonical, reachable variants of the same page (Vercel preview domain, ?utm_ parameters) compete with each other in
  // the index. Overridable per page, here the root as default.
  alternates: { canonical: "/" },
  // Owner verification for Search Console and Bing, only if the variables are set (shared/lib/site-verification.ts).
  verification: siteVerification(),
  title: {
    default: "PromptPrinter, from your idea to the finished prompt",
    template: "%s · PromptPrinter",
  },
  description: SITE_DESCRIPTION,
  keywords: [
    "AI prompts",
    "prompt generator",
    "prompt engineering",
    "ChatGPT",
    "Claude",
    "Gemini",
  ],
  openGraph: {
    title: "PromptPrinter",
    description: "From your idea to the finished prompt.",
    url: BASE_URL,
    siteName: "PromptPrinter",
    type: "website",
    locale: "en_GB",
  },
  twitter: {
    card: "summary_large_image",
    title: "PromptPrinter",
    description: "From your idea to the finished prompt.",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // QA finding K-1: asks Chrome/Android to resize the layout viewport itself
  // when the on-screen keyboard opens, instead of leaving it full-height and
  // just shrinking the visual viewport underneath — the mismatch that lets a
  // `sticky bottom-0` composer end up hidden behind the keyboard. iOS Safari
  // doesn't fully honor this the same way, that half is handled in
  // chat-composer.tsx via features/chat/hooks/use-visual-viewport-inset.ts instead.
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: LIGHT_THEME_COLOR },
    { media: "(prefers-color-scheme: dark)", color: DARK_THEME_COLOR },
  ],
};

/**
 * Deliberately without `headers()` and without ThemeProvider.
 * A `headers()` call in the root layout makes **the whole route tree** dynamic: all routes would be rendered server-side per call
 * and delivered with `Cache-Control: no-store`, also `/terms`, `/legal-notice` and the `/docs` pages, so unchanging text. Measured
 * live that cost 360–510 ms TTFB with `X-Vercel-Cache: MISS` throughout. Reading the CSP nonce for next-themes' anti-flash inline
 * script is exactly such a call, so the ThemeProvider sits only in `(app)/layout.tsx`, where rendering is dynamic anyway and the
 * nonce costs nothing.
 * The public pages lose nothing: they never had a theme choice. They are light, because `:root` in globals.css IS the light set,
 * and without a provider nobody sets a theme class.
 * `suppressHydrationWarning` stays: next-themes still writes the theme class on exactly this `<html>`, only from a layout further down.
 * MotionShell stays up here: `prefers-reduced-motion` is accessibility and must apply publicly too. A client component doesn't
 * make the page dynamic, only `headers()`/`cookies()` would.
 * SiteSpeedInsights (Vercel Speed Insights) stands here for the same reason: it should measure the public pages on which visitors
 * arrive, not only the app. Whether and what it sends stands in the component and in app/(marketing)/(legal)/privacy/page.tsx.
 */
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable}`}
    >
      <body className="font-sans antialiased">
        <MotionShell>{children}</MotionShell>
        <SiteSpeedInsights />
        <FreshDocumentForThirdParties />
      </body>
    </html>
  );
}
