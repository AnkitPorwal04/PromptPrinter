// The languages of the signed-in app. The public website and the sign-in are English and have no language choice (Kasum's decision
// for reach, changelog). In the app English is the default for everyone who hasn't chosen a language; accounts from before keep
// German (defaultLocaleFor in server/i18n.ts).
//
// A new language is added like this: code here in LOCALES, its own name and tags below, a dictionary under messages/<code>.ts,
// registered in server/i18n.ts. TypeScript reports every missing key because every dictionary must satisfy the type `Messages`
// from de.ts.

export const LOCALES = ["de", "en", "fr", "it", "es"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

/** Cookie with the chosen language (see cookie-inventory.ts). */
export const LOCALE_COOKIE = "pp-locale";

/** Each language names itself so it can be found even when one can't read the current one. */
export const LOCALE_NAMES: Record<Locale, string> = {
  de: "Deutsch",
  en: "English",
  fr: "Français",
  it: "Italiano",
  es: "Español",
};

/**
 * - `intl`: for dates, numbers and plurals (Intl.*). German as de-CH, the product comes from Basel and writes Swiss German elsewhere too.
 * - `speech`: for speech recognition in voice mode (Web Speech API).
 */
export const LOCALE_TAGS: Record<Locale, { intl: string; speech: string }> = {
  de: { intl: "de-CH", speech: "de-DE" },
  // British: date as "29 Sept 2026" instead of "Sep 29, 2026", closer to the European order the rest of the app thinks in.
  en: { intl: "en-GB", speech: "en-US" },
  fr: { intl: "fr-FR", speech: "fr-FR" },
  it: { intl: "it-IT", speech: "it-IT" },
  es: { intl: "es-ES", speech: "es-ES" },
};

/**
 * English name of the language, for instructions to a model ("Write the values in German"). That way the project analysis writes in
 * the interface's language instead of that of the sources.
 */
export const LOCALE_ENGLISH_NAMES: Record<Locale, string> = {
  de: "German",
  en: "English",
  fr: "French",
  it: "Italian",
  es: "Spanish",
};

export function toLocale(raw: unknown): Locale | null {
  return typeof raw === "string" && (LOCALES as readonly string[]).includes(raw)
    ? (raw as Locale)
    : null;
}
