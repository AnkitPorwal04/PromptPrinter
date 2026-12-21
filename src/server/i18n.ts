import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { de, type Messages } from "@/shared/i18n/messages/de";
import { en } from "@/shared/i18n/messages/en";
import { fr } from "@/shared/i18n/messages/fr";
import { it } from "@/shared/i18n/messages/it";
import { es } from "@/shared/i18n/messages/es";
import { DEFAULT_LOCALE, LOCALE_COOKIE, toLocale, type Locale } from "@/shared/i18n/locales";
import { getSessionProfile, getSessionUser } from "@/server/session";

// All dictionaries in one place, and only on the server: a client component gets exactly the active one through the
// I18nProvider, and the other languages never reach the browser bundle.
const CATALOG: Record<Locale, Messages> = {
  de,
  en,
  fr,
  it,
  es,
};

export function messagesFor(locale: Locale): Messages {
  return CATALOG[locale];
}

/** The language from the profile (`profiles.settings.locale`), if set. */
export function localeFromSettings(settings: unknown): Locale | null {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return null;
  return toLocale((settings as Record<string, unknown>).locale);
}

/**
 * From here English is the default. An account from before that has never chosen a language knows the app in German and
 * keeps it, instead of suddenly seeing English after the website switched. The value is the day after the switch, so
 * accounts from the day itself count too.
 */
export const ENGLISH_DEFAULT_SINCE = "2026-12-01T00:00:00Z";

/** The language for an account without a chosen language: German for accounts from before ENGLISH_DEFAULT_SINCE, otherwise English. */
export function defaultLocaleFor(accountCreatedAt: string | null | undefined): Locale {
  const created = accountCreatedAt ? Date.parse(accountCreatedAt) : Number.NaN;
  return created < Date.parse(ENGLISH_DEFAULT_SINCE) ? "de" : DEFAULT_LOCALE;
}

/**
 * The language of this request, for pages and layouts of the signed-in app.
 *
 * The cookie first: the language choice in the account menu sets it, and it costs no query. If it is missing (new device,
 * deleted cookies), the language from the profile applies; getSessionProfile() is cached per request and runs in the layout
 * anyway. Otherwise the default for the account (defaultLocaleFor).
 */
export const getLocale = cache(async (): Promise<Locale> => {
  const fromCookie = toLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  if (fromCookie) return fromCookie;
  const [profile, user] = await Promise.all([getSessionProfile(), getSessionUser()]);
  return localeFromSettings(profile?.settings) ?? defaultLocaleFor(user?.created_at);
});

/** This request's dictionary, for server components. */
export async function getT(): Promise<Messages> {
  return messagesFor(await getLocale());
}

/**
 * For API routes: the language from the cookie header of exactly this request.
 *
 * Only the cookie, no profile query on the hot path (see server/session.ts for why the API routes deliberately do not use
 * the request cache). It is only missing on a new device until the first page visit, then the I18nProvider writes it.
 *
 * Read from the request instead of next/headers: the route tests call POST(req) directly, outside a Next request context,
 * where cookies() throws.
 */
export function requestT(req: Request): { locale: Locale; t: Messages } {
  const value = (req.headers.get("cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${LOCALE_COOKIE}=`))
    ?.slice(LOCALE_COOKIE.length + 1);
  const locale = toLocale(value) ?? DEFAULT_LOCALE;
  return { locale, t: messagesFor(locale) };
}
