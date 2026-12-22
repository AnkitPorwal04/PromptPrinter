"use client";

import "client-only";

import { useEffect, type RefObject } from "react";

/**
 * The keyboard in the open mobile menu: Escape closes it and puts the focus back on its button, Tab runs in a circle through the
 * button and the links of the sheet. Without that the focus would walk on into the page the sheet covers.
 */
export function useMenuKeyboard(args: {
  open: boolean;
  onClose: () => void;
  toggle: RefObject<HTMLButtonElement | null>;
  sheet: RefObject<HTMLElement | null>;
}) {
  const { open, onClose, toggle, sheet } = args;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        toggle.current?.focus();
        return;
      }
      if (event.key !== "Tab" || !toggle.current) return;
      const links = [...(sheet.current?.querySelectorAll<HTMLElement>("a[href]") ?? [])];
      const circle = [toggle.current, ...links];
      const at = circle.indexOf(document.activeElement as HTMLElement);
      const next = at === -1 ? 0 : (at + (event.shiftKey ? -1 : 1) + circle.length) % circle.length;
      event.preventDefault();
      circle[next].focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, toggle, sheet]);
}
