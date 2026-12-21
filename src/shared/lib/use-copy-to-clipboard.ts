"use client";

import "client-only";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/shared/i18n/provider";
import { useOptionalToast } from "@/shared/ui/toast-context";

/**
 * Put text on the clipboard, with a short "Copied" afterwards. If `navigator.clipboard` is missing (over http on the home network)
 * or the browser refuses (window not in focus, permission denied), the way goes through a selection. If that fails too, a toast
 * says so; where there is none (public pages), the caller reads `failed` and says it itself. The call never throws.
 */
export function useCopyToClipboard(resetDelayMs = 1500) {
  const t = useT();
  const toasts = useOptionalToast();
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  // Counts every successful copy, also while `copied` is still showing: the animation (CopyMoment) thus restarts on a quick second click.
  const [copyCount, setCopyCount] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, []);

  /** true if the text is on the clipboard. `quiet`: no toast, the caller says the result itself. */
  async function copy(text: string, { quiet = false }: { quiet?: boolean } = {}): Promise<boolean> {
    setFailed(false);
    const ok = await writeToClipboard(text);
    // Unmounted meanwhile: show nothing any more and start no timer.
    if (!mounted.current) return ok;
    // An earlier click's timer would otherwise take "Copied" away from the new one too early.
    clearTimeout(timer.current);
    setCopied(ok);
    if (ok) {
      setCopyCount((n) => n + 1);
      timer.current = setTimeout(() => setCopied(false), resetDelayMs);
    } else {
      setFailed(true);
      if (!quiet) {
        toasts?.toast({ title: t.common.copyFailed, description: t.common.copyFailedHint, variant: "error" });
      }
    }
    return ok;
  }

  return { copied, failed, copy, copyCount };
}

async function writeToClipboard(text: string): Promise<boolean> {
  try {
    // Without a secure context there is no navigator.clipboard, the access then throws at once.
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return copyBySelection(text);
  }
}

/** The way without the clipboard API: select a field out of sight and let the browser copy. */
function copyBySelection(text: string): boolean {
  const previous = document.activeElement;
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.setAttribute("aria-hidden", "true");
  // With area, but transparent: a hidden field can't be selected.
  field.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0";
  document.body.appendChild(field);
  try {
    field.focus({ preventScroll: true });
    field.select();
    field.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
  }
}
