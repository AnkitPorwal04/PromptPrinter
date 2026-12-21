"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import { de, type Messages } from "@/shared/i18n/messages/de";
import { LOCALE_COOKIE, type Locale } from "@/shared/i18n/locales";

// The active dictionary for client components. The (app) layout reads the language on the server and passes in ONLY this one
// dictionary; the other languages never reach the browser.
//
// Outside every provider German applies, not `null` and not DEFAULT_LOCALE: the component tests render without a provider and check
// the German texts, so a component outside the layout doesn't crash. A public page that shows such a component wraps it in a
// provider with messagesFor("en") (the shared prompt under /shared). That costs the German dictionary in the bundle, once, about
// 10 KB gzipped.

type I18nValue = { locale: Locale; t: Messages };

const I18nContext = createContext<I18nValue>({ locale: "de", t: de });

export function I18nProvider({
  locale,
  messages,
  persistCookie = false,
  children,
}: {
  locale: Locale;
  messages: Messages;
  /**
   * The language came from the profile, not from the cookie (new device). The provider then writes the cookie so the API routes that
   * only read the cookie also answer in this language from now on.
   */
  persistCookie?: boolean;
  children: ReactNode;
}) {
  // <html lang> belongs to the root layout and stands fixed at "en" there (it may not read request data, otherwise all public pages
  // become dynamic, see tests/guards/static-public-pages.test.ts). Here, in the app, the client sets it and restores it on leaving.
  useEffect(() => {
    const html = document.documentElement;
    const previous = html.lang;
    html.lang = locale;
    return () => {
      html.lang = previous;
    };
  }, [locale]);

  useEffect(() => {
    if (!persistCookie) return;
    document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
  }, [persistCookie, locale]);

  return <I18nContext.Provider value={{ locale, t: messages }}>{children}</I18nContext.Provider>;
}

/** The dictionary of the active language. */
export function useT(): Messages {
  return useContext(I18nContext).t;
}

/** The active language, for Intl formatting and plurals. */
export function useLocale(): Locale {
  return useContext(I18nContext).locale;
}
