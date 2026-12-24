"use client";

import "client-only";

import { useEffect, useRef, useState } from "react";

/**
 * Whether a card is unfolded. `onOpened` is set while the address asks for this card: it then unfolds, scrolls into view, takes the
 * focus on its title and reports back, once per request.
 */
export function useAskedCard(onOpened?: () => void) {
  const asked = onOpened !== undefined;
  const [open, setOpen] = useState(asked);
  const titleRef = useRef<HTMLButtonElement>(null);
  const latest = useRef(onOpened);
  useEffect(() => {
    latest.current = onOpened;
  });

  useEffect(() => {
    if (!asked) return;
    setOpen(true);
    titleRef.current?.scrollIntoView({ block: "start" });
    titleRef.current?.focus({ preventScroll: true });
    latest.current?.();
  }, [asked]);

  return { open, setOpen, titleRef };
}
