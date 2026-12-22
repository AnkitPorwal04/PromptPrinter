"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Logo } from "@/shared/brand/logo";
import { Button } from "@/shared/ui/button";
import { MenuToggleIcon } from "@/shared/ui/menu-toggle-icon";
import { NavWave } from "@/shared/ui/nav-wave";
import { HeaderWater } from "@/features/marketing/components/header-water";
import { useMenuKeyboard } from "@/features/marketing/hooks/use-menu-keyboard";
import { cn } from "@/shared/lib/utils";

// All items stand directly in the header, without a submenu and without a "For developers" group: whoever looks for CLI or MCP
// should find it at a glance. "Features" is an anchor on the landing page (HowItWorks carries id="features"), the others are real
// pages.
//
// `route` is the path on which an item counts as the current page. Features has none: at the top of the landing page it would
// otherwise be marked although the section hasn't been reached.
//
// CLI points to /terminal because /cli is the confirmation page of the device sign-in (app/(app)/cli/).
export const MARKETING_NAV = [
  { label: "Features", href: "/#features", route: null },
  { label: "Open Source", href: "/open-source", route: "/open-source" },
  { label: "Skill", href: "/skill", route: "/skill" },
  { label: "CLI", href: "/terminal", route: "/terminal" },
  { label: "MCP", href: "/mcp", route: "/mcp" },
] as const;

// From this width links and buttons stand in the bar, below it the menu button opens the sheet. Five items plus logo and two buttons
// fit only from lg.
const DESKTOP_QUERY = "(min-width: 1024px)";

export function Navbar() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const toggle = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useMenuKeyboard({ open, onClose: close, toggle, sheet });

  // No scrolling while the menu is open.
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  // If the window grows past the breakpoint while the menu is open, it closes, otherwise the page content would stay locked.
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP_QUERY);
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) setOpen(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return (
    // Fixed at the top, and the same at the top as when scrolling: no pill, no appearing line, no darkening. The surface is a shade
    // darker than the hero and slightly translucent with blur because the content runs underneath (globals.css,
    // .site-header-surface). The pages carry their own spacing at the top for these 64 px.
    <header className="fixed inset-x-0 top-0 z-50">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-200 focus:rounded-lg focus:border focus:border-ring focus:bg-surface-raised focus:px-4 focus:py-2 focus:text-[13px] focus:text-foreground"
      >
        Skip to content
      </a>

      <div
        aria-hidden
        className="site-header-surface pointer-events-none absolute inset-0"
      />
      <HeaderWater />

      <nav
        aria-label="Main navigation"
        className="relative mx-auto flex h-16 w-full max-w-container items-center justify-between gap-4 px-6 md:px-8 lg:grid lg:grid-cols-[1fr_auto_1fr]"
      >
        {/* Three columns from lg: logo left, the five items truly centred, the buttons right. The outer columns are equally wide so the middle is the page's middle and not that of the remaining space. */}
        <Link
          href="/"
          onClick={close}
          className="flex items-center justify-self-start transition-opacity hover:opacity-80"
        >
          <Logo accentWordmark />
        </Link>
        {/* Every link carries the water pill and the wave (globals.css, .nav-pill / .nav-wave), the current page keeps both. */}
        <div className="hidden items-center gap-2 lg:flex xl:gap-4">
          {MARKETING_NAV.map((item) => {
            const active = item.route !== null && pathname === item.route;
            // The anchor is deliberately a native <a>, the pages are <Link>.
            const Tag = item.route === null ? "a" : Link;
            return (
              <Tag
                key={item.label}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group focus-glow relative isolate rounded-full px-4 py-2 text-[14px] transition-colors duration-200",
                  active
                    ? "font-medium text-accent-text"
                    : "text-secondary hover:text-accent-text",
                )}
              >
                <span
                  aria-hidden
                  data-active={active}
                  className="nav-pill absolute inset-0 -z-10 rounded-full bg-accent-subtle"
                />
                {item.label}
                <NavWave active={active} />
              </Tag>
            );
          })}
        </div>

        {/* No theme switch: the public site stays light, the choice lies in the app's settings. */}
        <div className="flex items-center gap-2 justify-self-end">
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="hidden lg:inline-flex"
          >
            <Link href="/login">Sign in</Link>
          </Button>
          <Button
            asChild
            size="sm"
            variant="primary"
            className="hidden lg:inline-flex"
          >
            <Link href="/signup">Get started</Link>
          </Button>
          <Button
            ref={toggle}
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setOpen((v) => !v)}
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="mobile-menu"
            className="h-9 w-9 lg:hidden"
          >
            <MenuToggleIcon open={open} className="size-5" duration={300} />
          </Button>
        </div>
      </nav>

      <MobileMenu ref={sheet} open={open} pathname={pathname} onClose={close} />
    </header>
  );
}

/** The sheet below the bar, full height. Closed it is gone for screen readers too (display:none). */
function MobileMenu({
  ref,
  open,
  pathname,
  onClose,
}: {
  ref: React.Ref<HTMLDivElement>;
  open: boolean;
  pathname: string;
  onClose: () => void;
}) {
  return (
    <div
      ref={ref}
      id="mobile-menu"
      className={cn(
        "fixed inset-x-0 bottom-0 top-16 z-40 bg-background lg:hidden",
        open ? "block" : "hidden",
      )}
    >
      <div className="flex h-full flex-col justify-between gap-y-2 p-6 motion-safe:animate-menu-in">
        {/* Like the desktop links, carried over to a full row: the tint lies on the whole row, an arrow appears instead of the wave. Opacity only, so nothing that reduced-motion has to intercept. */}
        <nav aria-label="Mobile navigation" className="grid gap-y-1">
          {MARKETING_NAV.map((item) => {
            const active = item.route !== null && pathname === item.route;
            const Tag = item.route === null ? "a" : Link;
            return (
              <Tag
                key={item.label}
                href={item.href}
                onClick={onClose}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group flex items-center rounded-lg px-3 py-3 text-base transition-colors duration-200",
                  active
                    ? "bg-accent-subtle font-medium text-accent-text"
                    : "text-foreground/85 hover:bg-accent-subtle hover:text-accent-text",
                )}
              >
                {item.label}
                <ArrowRight
                  aria-hidden
                  strokeWidth={1.8}
                  className={cn(
                    "ml-auto h-4 w-4 text-accent-text transition-opacity duration-200",
                    active
                      ? "opacity-100"
                      : "opacity-0 group-hover:opacity-100",
                  )}
                />
              </Tag>
            );
          })}
        </nav>
        <div className="flex flex-col gap-2">
          <Button asChild variant="ghost" className="w-full">
            <Link href="/login" onClick={onClose}>
              Sign in
            </Link>
          </Button>
          <Button asChild variant="primary" className="w-full">
            <Link href="/signup" onClick={onClose}>
              Get started
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
