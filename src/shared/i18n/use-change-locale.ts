"use client";

import "client-only";

import { useCallback, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/shared/supabase/client";
import { LOCALE_COOKIE, type Locale } from "@/shared/i18n/locales";

/**
 * The language choice, shared by account menu, mobile drawer and settings.
 *
 * Two places, two jobs:
 * - the cookie `pp-locale` tells every following request at once which language to render in, without a database query;
 * - `profiles.settings.locale` takes the choice to other devices (the (app) layout reads it there as long as no cookie exists).
 *
 * The profile write is deliberately "best effort": the cookie is already set, so the app switches language even when the row can't
 * be written right now. Then router.refresh() re-renders the server components in the new language without leaving the page (an
 * open chat with a draft in the input field stays).
 */
export function useChangeLocale() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const change = useCallback(
    async (next: Locale) => {
      document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
      try {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user) {
          // settings is a JSONB column with further keys (e.g. interested_in), so read, merge, write back.
          const { data: profile, error } = await supabase
            .from("profiles")
            .select("settings")
            .eq("id", user.id)
            .maybeSingle();
          // Unread settings are not empty settings: writing now would wipe the other keys.
          if (error || !profile) throw new Error("settings unreadable");
          const current =
            profile.settings && typeof profile.settings === "object" && !Array.isArray(profile.settings)
              ? (profile.settings as Record<string, unknown>)
              : {};
          await supabase
            .from("profiles")
            .update({ settings: { ...current, locale: next } })
            .eq("id", user.id);
        }
      } catch {
        // See above: the cookie carries the choice for this device anyway.
      }
      startTransition(() => router.refresh());
    },
    [router]
  );

  return { change, pending };
}
