"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ComponentProps } from "react";

/**
 * next-themes, gemountet **nur im eingeloggten Bereich** (`(app)/layout.tsx`).
 *
 * Nicht im Root-Layout: das Anti-Flash-Inline-Script braucht den CSP-Nonce, und der kommt über `headers()`. Dort
 * gelesen, machte er den ganzen Routenbaum dynamisch, die öffentlichen Seiten sollen aber statisch vom CDN kommen.
 * Sie haben keine Theme-Wahl und sind hell, weil `:root` in globals.css der helle Satz ist und dort keine
 * Theme-Klasse gesetzt wird. Weil es den Provider nur unter `(app)` gibt, braucht es keine Liste der App-Routen.
 *
 * MotionConfig sitzt im Root-Layout (`motion-shell.tsx`): reduced-motion ist eine Einstellung zur
 * Barrierefreiheit und gilt auch auf den öffentlichen Seiten.
 */
export function ThemeProvider({
  children,
  ...props
}: ComponentProps<typeof NextThemesProvider>) {
  // React meldet jedes `<script>`, das es selbst im Browser rendert, als Fehler, und Next legt dafür im Dev-Modus
  // sein Fehlerfenster über die Seite, das auch Klicks abfängt. Das Script von next-themes wirkt nur aus dem HTML
  // des Servers; im Browser bekommt es deshalb einen Datentyp, den React weder ausführt noch meldet.
  const scriptProps = typeof window === "undefined" ? undefined : { type: "application/json" };

  return (
    <NextThemesProvider scriptProps={scriptProps} {...props}>
      {children}
    </NextThemesProvider>
  );
}
