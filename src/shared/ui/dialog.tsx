"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, m } from "framer-motion";
import { cn } from "@/shared/lib/utils";

// The shared frame of modal windows: `Dialog` (portal, dimmed background, animation) and below it `useModal`, the keyboard side of
// `aria-modal`. The hook is also used by whoever builds their own window (the mobile navigation's drawer).

// What the Tab key can reach. `tabIndex={-1}` and `disabled` take an element out.
const CANDIDATES = 'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]';

function tabbable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(CANDIDATES)).filter(
    (el) => el.tabIndex >= 0 && !el.matches(":disabled")
  );
}

/** Tab stays in the frame: at the ends the focus jumps to the other end, in between the browser runs as usual. */
function keepTabInside(e: KeyboardEvent, container: HTMLElement) {
  const items = tabbable(container);
  const active = document.activeElement;
  const back = e.shiftKey;
  // In the direction of travel: the first element here is the target when the focus comes from outside.
  const ordered = back ? [...items].reverse() : items;
  let target: HTMLElement | undefined;
  if (items.includes(active as HTMLElement)) {
    if (active !== ordered[ordered.length - 1]) return;
    target = ordered[0];
  } else {
    // The focus lies outside, on the frame itself or on a button that has been disabled meanwhile. From an element in the frame it goes
    // to the next in the direction of travel.
    const within = active && active !== container && container.contains(active);
    const side = back ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
    const next = within ? ordered.find((el) => active.compareDocumentPosition(el) & side) : undefined;
    target = next ?? ordered[0];
  }
  e.preventDefault();
  (target ?? container).focus();
}

// The open modal windows in the order in which they opened. Keys apply only to the topmost.
const openModals: symbol[] = [];

/** Is a modal window already open? Then a global shortcut doesn't open a second. */
export function isModalOpen() {
  return openModals.length > 0;
}

type ModalOptions = {
  /** Escape. The caller decides whether closing is allowed right now. */
  onClose: () => void;
  /** Where the focus goes on opening, otherwise to the first reachable element. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** `false` leaves the focus where it is on closing, such as before a page change. */
  returnFocus?: () => boolean;
};

/**
 * As long as `open` holds: bring the focus into the window, keep Tab in it, report Escape, and on closing return the focus to the
 * element that had it before. `containerRef` needs `tabIndex={-1}`: the focus lands there when nothing in the window is reachable.
 */
export function useModal({
  open,
  containerRef,
  ...options
}: ModalOptions & { open: boolean; containerRef: RefObject<HTMLElement | null> }) {
  // The callers pass new functions on every render; opening itself must not rerun because of that.
  const latest = useRef<ModalOptions>(options);
  useEffect(() => {
    latest.current = options;
  });

  useEffect(() => {
    if (!open) return;
    const id = Symbol("modal");
    openModals.push(id);
    const onTop = () => openModals[openModals.length - 1] === id;
    const opener =
      document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null;

    // Only a moment later: the key that opened the window shouldn't already trigger something in it.
    const timer = window.setTimeout(() => {
      const container = containerRef.current;
      if (!container || !onTop()) return;
      const target = latest.current.initialFocusRef?.current ?? tabbable(container)[0] ?? container;
      target.focus({ preventScroll: true });
      // A disabled target doesn't accept the focus.
      if (document.activeElement !== target) container.focus({ preventScroll: true });
    }, 20);

    function onKeyDown(e: KeyboardEvent) {
      if (!onTop()) return;
      if (e.key === "Tab") {
        if (containerRef.current) keepTabInside(e, containerRef.current);
      } else if (e.key === "Escape" && !e.isComposing) {
        e.preventDefault();
        latest.current.onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
      openModals.splice(openModals.indexOf(id), 1);
      // Back only if the focus still lies here or is lost: whoever has put it elsewhere meanwhile keeps it.
      const active = document.activeElement;
      // eslint-disable-next-line react-hooks/exhaustive-deps -- intended: the frame at closing is what counts
      const unclaimed = !active || active === document.body || containerRef.current?.contains(active);
      if (unclaimed && opener?.isConnected && (latest.current.returnFocus?.() ?? true)) opener.focus();
    };
  }, [open, containerRef]);
}

const PLACEMENT = {
  center: { overlay: "z-95 items-center", panel: "max-w-md", y: 8 },
  top: { overlay: "z-90 pt-[12vh]", panel: "h-fit max-w-xl", y: -8 },
} as const;

/** Modal dialog over a dimmed background. A click outside and Escape call `onClose`. */
export function Dialog({
  open,
  label,
  placement = "center",
  children,
  ...modal
}: ModalOptions & {
  open: boolean;
  /** The dialog's name for screen readers. */
  label: string;
  /** "top": placed at the top and wider, for the command palette. */
  placement?: keyof typeof PLACEMENT;
  children: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => setMounted(true), []);
  useModal({ open, containerRef: panelRef, ...modal });

  if (!mounted) return null;
  const { overlay, panel, y } = PLACEMENT[placement];

  return createPortal(
    <AnimatePresence>
      {open && (
        <m.div
          className={cn("fixed inset-0 flex justify-center bg-black/60 px-4 backdrop-blur-xs", overlay)}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onMouseDown={(e) => {
            // Without it the browser would take the focus away again from the element that is just getting it back.
            e.preventDefault();
            modal.onClose();
          }}
        >
          <m.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label={label}
            tabIndex={-1}
            initial={{ opacity: 0, scale: 0.98, y }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            onMouseDown={(e) => e.stopPropagation()}
            className={cn(
              "w-full overflow-hidden rounded-xl border border-border bg-surface-raised shadow-elevated focus:outline-hidden",
              panel
            )}
          >
            {children}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
