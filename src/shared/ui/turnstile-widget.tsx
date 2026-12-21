"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Cloudflare Turnstile site key, public by design (NEXT_PUBLIC_). When unset,
 * the widget renders nothing and the auth forms skip their captcha guard, so
 * local dev and tests keep working without any Cloudflare setup.
 *
 * The matching SECRET lives in this app's own environment as TURNSTILE_SECRET
 * and is redeemed by POST /api/auth (see server/security/turnstile.ts). It used to be
 * documented here as belonging in Supabase → Authentication → Attack
 * Protection → CAPTCHA instead — but that setting was never switched on, so
 * for as long as that comment stood, nothing verified these tokens at all.
 *
 * ⚠️ Enabling the Supabase setting NOW would break logins rather than add a
 * second layer: a token can be redeemed once, and /api/auth already redeems it.
 */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

/**
 * Segments this integration in the Turnstile dashboard's analytics. Not a
 * security control — the server does not compare it on the way back, since all
 * four auth surfaces share one action, so a check would reject nothing real
 * while turning a tab left open across a deploy into a failed human check.
 */
const TURNSTILE_ACTION = "turnstile-spin-v2";

type TurnstileApi = {
  render: (container: HTMLElement, params: Record<string, unknown>) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

// Without an upper limit, with a blocked script or one that never arrives (ad blocker, company proxy, a Cloudflare outage) the user
// would stand before an empty 65px box while the forms still demanded "confirm you are human", a request nothing on the screen
// could fulfil. Generous enough that ordinary load time (typically <1s) never triggers it.
const LOAD_TIMEOUT_MS = 8000;

/**
 * Shows the box "Confirm that you are human" and reports the token upward (`null` when it expires or fails). A token is valid only
 * once: if `resetSignal` is raised, the widget issues a new one. `onToken` must stay stable, otherwise the widget mounts anew. Forms
 * take both props from `useTurnstile` (use-turnstile.ts).
 */
export function TurnstileWidget({
  onToken,
  resetSignal = 0,
}: {
  onToken: (token: string | null) => void;
  resetSignal?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  // State for "the script never arrived".
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return;
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    // A pure React state check (loadFailed) wouldn't have been enough here: this effect doesn't rerun just because the rendered branch
    // changes. Without this flag a LATE "load" (after the timeout, but before unmount) could still apply `renderWidget()` to the
    // `container` already removed from the DOM: the error message stayed visible, the real widget rendered invisibly into a node nobody
    // sees any more, and `onToken` never fires.
    let timedOut = false;
    setLoadFailed(false);

    // Catches both "the script never arrived" (timeout) and "arrived, but render() never appeared" (window.turnstile is set, say, but
    // the Cloudflare challenge itself hangs): the timer runs in any case until renderWidget stops it.
    const timeout = window.setTimeout(() => {
      if (!cancelled && !widgetIdRef.current) {
        timedOut = true;
        setLoadFailed(true);
      }
    }, LOAD_TIMEOUT_MS);

    function renderWidget() {
      if (cancelled || timedOut || !container || !window.turnstile || widgetIdRef.current) return;
      window.clearTimeout(timeout);
      widgetIdRef.current = window.turnstile.render(container, {
        sitekey: TURNSTILE_SITE_KEY,
        action: TURNSTILE_ACTION,
        // The public site is forced to the light theme (Theme-Entscheidung).
        theme: "light",
        language: "en",
        callback: (token: string) => onToken(token),
        "expired-callback": () => onToken(null),
        "error-callback": () => onToken(null),
      });
    }

    if (window.turnstile) {
      renderWidget();
    } else {
      // Load the script once, app-wide, a second widget (login → signup
      // navigation) reuses the same tag instead of appending another.
      let script = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
      if (!script) {
        script = document.createElement("script");
        script.src = SCRIPT_SRC;
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
      script.addEventListener("load", renderWidget, { once: true });
      // A blocked script (ad blocker, company proxy) never triggers "load" but "error": without this listener this most frequent case
      // would stay unhandled and silently wait for the timeout instead of reporting at once.
      script.addEventListener(
        "error",
        () => {
          if (!cancelled) setLoadFailed(true);
        },
        { once: true }
      );
    }

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [onToken]);

  useEffect(() => {
    if (resetSignal > 0 && widgetIdRef.current && window.turnstile) {
      window.turnstile.reset(widgetIdRef.current);
    }
  }, [resetSignal]);

  if (!TURNSTILE_SITE_KEY) return null;

  if (loadFailed) {
    return (
      <p role="alert" className="min-h-[65px] text-[13px] leading-relaxed text-destructive">
        Cloudflare&apos;s human check couldn&apos;t load (an ad or script blocker?
        A company network?). Please turn the blocker off for this page and
        reload it.
      </p>
    );
  }

  // min-h matches the widget's normal size so it never causes layout shift.
  return <div ref={containerRef} className="min-h-[65px]" />;
}
