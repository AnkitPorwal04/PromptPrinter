"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/shared/lib/utils";

// An entry in the account menu that opens a second panel at the side ("Learn more", "Language"), as in Claude. At most one is open
// at a time; so the account menu holds the state, not this entry.
// Pattern: disclosure (button with aria-expanded + aria-controls), no ARIA "menu": the rest of the account menu is a list of
// ordinary links, and a role="menu" would make screen readers expect arrow-key navigation across ALL entries, which isn't there.
// Positioned against the viewport (fixed), for the same reason as the account menu itself: the sidebar clips its overflow. The
// panel sits to the right of the menu, its bottom edge level with the entry, and grows upward: the account menu always stands at the bottom of the screen.

const FLYOUT_WIDTH = 248;
const GAP = 6;
const GUTTER = 8;

export function AccountSubmenu({
  id,
  label,
  Icon,
  hint,
  open,
  onOpenChange,
  children,
}: {
  id: string;
  label: string;
  Icon: LucideIcon;
  /** A short value on the right of the entry, e.g. the current language. */
  hint?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  // Opened by keyboard? Then focus moves into the panel, not with the mouse (otherwise the focus ring jumps around when merely hovering).
  const focusOnOpen = useRef(false);
  const [pos, setPos] = useState<{ left: number; bottom: number; maxHeight: number } | null>(
    null
  );

  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    function measure() {
      const trigger = triggerRef.current;
      const menu = trigger?.closest<HTMLElement>("[data-account-menu]");
      if (!trigger || !menu) return;
      const row = trigger.getBoundingClientRect();
      const box = menu.getBoundingClientRect();
      const width = Math.min(FLYOUT_WIDTH, window.innerWidth - GUTTER * 2);
      // To the right of the menu; if it doesn't fit there, to the left.
      let left = box.right + GAP;
      if (left + width > window.innerWidth - GUTTER) left = box.left - width - GAP;
      left = Math.max(GUTTER, left);
      const bottom = Math.max(GUTTER, window.innerHeight - row.bottom - GAP);
      setPos({ left, bottom, maxHeight: window.innerHeight - bottom - GUTTER });
    }
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open]);

  useEffect(() => {
    if (!open || !pos || !focusOnOpen.current) return;
    focusOnOpen.current = false;
    panelRef.current?.querySelector<HTMLElement>("a, button")?.focus();
  }, [open, pos]);

  function close() {
    onOpenChange(false);
    triggerRef.current?.focus();
  }

  function onPanelKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape" || e.key === "ArrowLeft") {
      e.preventDefault();
      // Close only the submenu, not the whole account menu (whose Escape listener hangs on window and would otherwise be next).
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = Array.from(
        panelRef.current?.querySelectorAll<HTMLElement>("a, button") ?? []
      );
      const i = items.indexOf(document.activeElement as HTMLElement);
      const next = e.key === "ArrowDown" ? i + 1 : i - 1;
      items[(next + items.length) % items.length]?.focus();
    }
  }

  const panelId = `${id}-panel`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={(e) => {
          // detail === 0: triggered by Enter/Space, not by mouse.
          focusOnOpen.current = e.detail === 0;
          // Open, don't toggle: the mouse has usually already opened the panel on hover, a toggle would close it again with the click. It
          // closes with Escape, left arrow, clicking away or through another entry.
          if (open && focusOnOpen.current) {
            panelRef.current?.querySelector<HTMLElement>("a, button")?.focus();
            focusOnOpen.current = false;
          }
          onOpenChange(true);
        }}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") onOpenChange(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") {
            e.preventDefault();
            focusOnOpen.current = true;
            onOpenChange(true);
          }
        }}
        className={cn(
          "flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-[13px] transition-colors hover:bg-surface-hover hover:text-foreground",
          open ? "bg-surface-hover text-foreground" : "text-muted-foreground"
        )}
      >
        <Icon className="h-4 w-4 shrink-0" strokeWidth={1.8} />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {hint && <span className="shrink-0 text-[12px] text-tertiary">{hint}</span>}
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-tertiary" strokeWidth={2} />
      </button>

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="group"
          aria-label={label}
          onKeyDown={onPanelKeyDown}
          style={
            pos
              ? { left: pos.left, bottom: pos.bottom, maxHeight: pos.maxHeight, width: FLYOUT_WIDTH }
              : undefined
          }
          className={cn(
            "fixed z-60 overflow-y-auto rounded-xl border border-border bg-surface-raised p-1.5 shadow-elevated",
            !pos && "invisible"
          )}
        >
          {children}
        </div>
      )}
    </>
  );
}

/** A row in the submenu, the same look as the entries in the account menu. */
export const SUBMENU_ROW =
  "focus-glow flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-[13px] text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground";
