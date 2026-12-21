"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ComponentProps } from "react";

/**
 * next-themes, mounted **only in the signed-in area** (`(app)/layout.tsx`).
 *
 * Not in the root layout: the anti-flash inline script needs the CSP nonce, and that comes through `headers()`. Read there, it
 * would make the whole route tree dynamic, but the public pages should come statically from the CDN. They have no theme choice and
 * are light, because `:root` in globals.css is the light set and no theme class is set there. Because the provider exists only
 * under `(app)`, no list of the app routes is needed.
 *
 * MotionConfig sits in the root layout (`motion-shell.tsx`): reduced motion is an accessibility setting and applies on the public
 * pages too.
 */
export function ThemeProvider({
  children,
  ...props
}: ComponentProps<typeof NextThemesProvider>) {
  // React reports every `<script>` it renders itself in the browser as an error, and for that Next puts its error window over the
  // page in dev mode, which also swallows clicks. next-themes' script works only from the server's HTML; in the browser it therefore
  // gets a data type that React neither runs nor reports.
  const scriptProps = typeof window === "undefined" ? undefined : { type: "application/json" };

  return (
    <NextThemesProvider scriptProps={scriptProps} {...props}>
      {children}
    </NextThemesProvider>
  );
}
