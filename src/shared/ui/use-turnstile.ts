"use client";

import "client-only";

import { useCallback, useState } from "react";
import { TURNSTILE_SITE_KEY } from "@/shared/ui/turnstile-widget";

/** The rejection when someone submits before the human check has delivered a token. */
export const CAPTCHA_MISSING_MESSAGE = "Please confirm quickly that you're a human.";

/**
 * The state of a form's human check, next to `<TurnstileWidget>`. A Turnstile token can be redeemed only once, and every call may
 * have used it up, also a failed one. Every error branch after which the form stays therefore calls `refresh()`: the old token is
 * gone and the widget issues a new one. Without it the second attempt fails with "timeout-or-duplicate".
 */
export function useTurnstile() {
  const [token, setToken] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const refresh = useCallback(() => {
    setToken(null);
    setResetSignal((n) => n + 1);
  }, []);

  return {
    token,
    /** A site key is set, but no token yet: don't submit. */
    missing: Boolean(TURNSTILE_SITE_KEY) && !token,
    refresh,
    /** `setToken` stays the same function, otherwise the widget would mount anew. */
    widgetProps: { onToken: setToken, resetSignal },
  };
}
