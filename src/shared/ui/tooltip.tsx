"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/shared/lib/utils";

// A tooltip as ChatGPT and Claude show it on the composer's plus button: a small dark pill with the action's name, shortly after hovering.
// It is deliberately ONLY an addition. The button itself carries the same text as aria-label, so the pill is aria-hidden: a screen
// reader hears the name once, not twice. And because a tooltip must never be the only way to an information, on touch devices (no
// hover) nothing important stands only here.
// Two triggers, deliberately of different speed:
//   * Mouse hover only after a short delay (HOVER_DELAY_MS), so a pointer that merely passes by makes nothing flash.
//   * Keyboard focus at once. A click also sets the focus, and the pill would then stay while the file dialog is open and after:
//     exactly what it shouldn't. So a focus that comes between pointerdown and pointerup doesn't count (ref `pressing`).
//     `:focus-visible` alone isn't enough, because not every environment rejects it after a click (jsdom 31 treats it like `:focus`).

const HOVER_DELAY_MS = 400;

export function Tooltip({
  label,
  children,
  align = "center",
  className,
}: {
  label: string;
  children: React.ReactNode;
  /**
   * Where the pill sits below the trigger. "start" flush with the left edge: a button at the composer's left edge would push a
   * centred pill out of the container (and on the phone off the screen).
   */
  align?: "center" | "start";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressing = useRef(false);

  function cancel() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }

  // When the trigger disappears no timer may fire any more.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  return (
    <span
      className={cn("relative inline-flex", className)}
      onPointerEnter={(e) => {
        // Touch fires pointerenter on tapping: no tooltip there, there is no hover, and it would stay after the tap.
        if (e.pointerType !== "mouse") return;
        cancel();
        timer.current = setTimeout(() => setOpen(true), HOVER_DELAY_MS);
      }}
      onPointerLeave={() => {
        pressing.current = false;
        cancel();
        setOpen(false);
      }}
      onPointerDown={() => {
        // Whoever clicks has already given the answer to "what does this do?".
        pressing.current = true;
        cancel();
        setOpen(false);
      }}
      onPointerUp={() => {
        pressing.current = false;
      }}
      onPointerCancel={() => {
        pressing.current = false;
      }}
      onFocus={(e) => {
        if (pressing.current) return;
        if (e.target instanceof HTMLElement && e.target.matches(":focus-visible")) {
          cancel();
          setOpen(true);
        }
      }}
      onBlur={() => {
        pressing.current = false;
        cancel();
        setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          cancel();
          setOpen(false);
        }
      }}
    >
      {children}
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute top-full z-30 mt-2 whitespace-nowrap rounded-lg bg-primary px-2.5 py-1.5 text-[12.5px] font-medium leading-none text-primary-foreground shadow-lg transition-opacity duration-150",
          align === "start" ? "left-0" : "left-1/2 -translate-x-1/2",
          open ? "opacity-100" : "opacity-0"
        )}
      >
        {label}
      </span>
    </span>
  );
}
