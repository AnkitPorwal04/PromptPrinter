"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Check, ChevronDown, Globe, Info, LogOut, Loader2 } from "lucide-react";
import { AdminBadge } from "@/shared/ui/admin-badge";
import { learnMoreLinks, secondaryNav } from "@/shell/lib/nav";
import { ariaShortcut, formatShortcut, isMacPlatform } from "@/shell/lib/shortcuts";
import { AccountSubmenu, SUBMENU_ROW } from "@/shell/components/account-submenu";
import { createClient } from "@/shared/supabase/client";
import { cn } from "@/shared/lib/utils";
import { useLocale, useT } from "@/shared/i18n/provider";
import { LOCALES, LOCALE_NAMES } from "@/shared/i18n/locales";
import { useChangeLocale } from "@/shared/i18n/use-change-locale";

// ─── Account menu: identity + account destinations + language + learn more + sign out ───
// Sits at the bottom of the sidebar in both states. Expanded it opens upward (there is no room below), collapsed to the right
// beside the icon bar. A file of its own, because shortcuts and side submenus would otherwise make up most of sidebar.tsx.

export type AccountProps = {
  email: string;
  /** A role (profiles.is_admin), not a plan: only it gets a badge. */
  isAdmin: boolean;
  displayName?: string | null;
};

// The panel's natural width. It is anchored to the viewport rather than to the sidebar because the sidebar clips its own overflow
// (it has to: the collapse animates `width`, and without clipping the full-width content would spill out of the rail
// mid-transition). An absolutely-positioned panel inside that box gets cut off in both states, off the right edge of a narrow
// expanded sidebar, and completely when collapsed, where it opens beside the rail.
// 288 rather than 256, since the shortcut hints: "Saved prompts" plus "Ctrl+Shift+S" no longer fits in 256 without truncation.
const ACCOUNT_MENU_WIDTH = 288;
const VIEWPORT_GUTTER = 8;

const MENU_ROW =
  "flex items-center gap-2.5 rounded-md px-3 py-2 text-[13px] text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground";

type Submenu = "language" | "learn-more" | null;

/** What stands on the button. Its purpose follows the visible name and is no aria-label: whoever operates by voice says what they read (WCAG 2.5.3). */
function TriggerContent(props: { label: string; initial: string; isAdmin: boolean; collapsed: boolean }) {
  const { label, initial, isAdmin, collapsed } = props;
  const t = useT();
  return (
    <>
      <div
        aria-hidden
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-[12px] font-semibold text-accent-foreground"
      >
        {initial}
      </div>
      {!collapsed && (
        <>
          <span className="min-w-0 flex-1 truncate text-left text-[13px]">{label}</span>
          {isAdmin && <AdminBadge />}
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </>
      )}
      <span className="sr-only">{t.shell.accountMenu}</span>
    </>
  );
}

export function AccountMenu({
  collapsed,
  email,
  isAdmin,
  displayName,
}: { collapsed: boolean } & AccountProps) {
  const t = useT();
  const locale = useLocale();
  const { change: changeLocale, pending: localePending } = useChangeLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [submenu, setSubmenu] = useState<Submenu>(null);
  const [signingOut, setSigningOut] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  // Viewport coordinates for the open panel; null until measured, so it never
  // paints for a frame in the top-left corner before being positioned.
  const [anchor, setAnchor] = useState<{
    left: number;
    bottom: number;
    width: number;
  } | null>(null);

  function close() {
    setOpen(false);
    setSubmenu(null);
  }

  useEffect(() => {
    if (!open) {
      setAnchor(null);
      return;
    }
    function measure() {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const width = Math.min(ACCOUNT_MENU_WIDTH, window.innerWidth - VIEWPORT_GUTTER * 2);
      // Collapsed the panel sits beside the rail, expanded it rises from the
      // trigger's own left edge. Either way it is then pushed back inside the
      // viewport, which is what keeps a narrow sidebar (or a narrow window)
      // from pushing it off-screen.
      const preferredLeft = collapsed ? rect.right + VIEWPORT_GUTTER : rect.left;
      const left = Math.max(
        VIEWPORT_GUTTER,
        Math.min(preferredLeft, window.innerWidth - width - VIEWPORT_GUTTER)
      );
      const bottom = collapsed
        ? Math.max(VIEWPORT_GUTTER, window.innerHeight - rect.bottom)
        : window.innerHeight - rect.top + VIEWPORT_GUTTER;
      setAnchor({ left, bottom, width });
    }
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open, collapsed]);

  const label = displayName || email.split("@")[0] || t.shell.fallbackName;
  const initial = (label[0] ?? "?").toUpperCase();
  const mac = open && isMacPlatform();

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      // An open submenu first, the whole menu only on the second press.
      if (submenu) setSubmenu(null);
      else setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, submenu]);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      router.push("/login");
      router.refresh();
    } catch {
      setSigningOut(false);
    }
  }

  // If the mouse moves over an ordinary entry, an open submenu closes, as in every desktop menu.
  const closeSubmenuOnHover = {
    onPointerEnter: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse") setSubmenu(null);
    },
  };

  return (
    <div className="relative w-full">
      {/* No aria-haspopup (#151): that would announce "menu" and make arrow keys through the entries expected. The panel is a list of ordinary links, as the comment in account-submenu.tsx records: disclosure (aria-expanded), no ARIA menu. */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        className={cn(
          "flex items-center rounded-lg text-foreground/85 transition-colors hover:bg-surface-hover",
          collapsed ? "h-10 w-10 justify-center" : "w-full gap-2.5 px-2 py-2"
        )}
      >
        <TriggerContent label={label} initial={initial} isAdmin={isAdmin} collapsed={collapsed} />
      </button>

      {open && (
        <>
          {/* click-away backdrop */}
          <button
            aria-label={t.shell.closeMenu}
            className="fixed inset-0 z-40 cursor-default"
            onClick={close}
          />
          <div
            data-account-menu
            style={
              anchor
                ? { left: anchor.left, bottom: anchor.bottom, width: anchor.width }
                : undefined
            }
            className={cn(
              "fixed z-50 overflow-hidden rounded-xl border border-border bg-surface-raised shadow-elevated",
              !anchor && "invisible"
            )}
          >
            <div className="border-b border-border px-4 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-[13px] font-semibold text-accent-foreground">
                  {initial}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-foreground">{label}</div>
                  <div className="truncate text-[12px] text-muted-foreground">{email}</div>
                </div>
              </div>
              {isAdmin && (
                <div className="mt-2">
                  <AdminBadge />
                </div>
              )}
            </div>
            <div className="p-1.5">
              {secondaryNav.map(({ labelKey, href, Icon, shortcut }) => (
                <Link
                  key={href}
                  href={href}
                  onClick={close}
                  {...closeSubmenuOnHover}
                  aria-keyshortcuts={shortcut ? ariaShortcut(shortcut) : undefined}
                  className={MENU_ROW}
                >
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                  <span className="min-w-0 flex-1 truncate">{t.nav[labelKey]}</span>
                  {/* Only a hint for the eye, screen readers get the shortcut through aria-keyshortcuts on the link itself. The menu renders only after a click, so always in the browser: isMacPlatform() can't produce a hydration difference here. */}
                  {shortcut && (
                    <kbd
                      aria-hidden
                      className="shrink-0 font-sans text-[12px] tabular-nums tracking-wide text-tertiary"
                    >
                      {formatShortcut(shortcut, mac, t.shell.ctrlKey)}
                    </kbd>
                  )}
                </Link>
              ))}
            </div>
            <div className="border-t border-border p-1.5">
              {/* Language. Each language stands in its own name, so one finds theirs even if one can't read the current one. The choice stays visible in the menu (tick), so the menu doesn't close. */}
              <AccountSubmenu
                id="account-language"
                label={t.nav.language}
                Icon={Globe}
                hint={LOCALE_NAMES[locale]}
                open={submenu === "language"}
                onOpenChange={(next) => setSubmenu(next ? "language" : null)}
              >
                {LOCALES.map((code) => {
                  const active = code === locale;
                  return (
                    <button
                      key={code}
                      type="button"
                      lang={code}
                      aria-pressed={active}
                      disabled={localePending}
                      onClick={() => !active && void changeLocale(code)}
                      className={cn(SUBMENU_ROW, active && "text-foreground")}
                    >
                      <span className="min-w-0 flex-1 truncate">{LOCALE_NAMES[code]}</span>
                      {active && <Check aria-hidden className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </AccountSubmenu>
              <AccountSubmenu
                id="account-learn-more"
                label={t.nav.learnMore}
                Icon={Info}
                open={submenu === "learn-more"}
                onOpenChange={(next) => setSubmenu(next ? "learn-more" : null)}
              >
                {/* New tab: the legal texts and the help are marketing pages with their own navigation. In the same tab one would leave the app in the middle of a chat, along with an unsent draft in the input. */}
                {learnMoreLinks.map((l) => (
                  <a
                    key={l.href}
                    href={l.href}
                    target="_blank"
                    rel="noopener"
                    onClick={close}
                    className={SUBMENU_ROW}
                  >
                    <span className="min-w-0 flex-1 truncate">{t.nav[l.labelKey]}</span>
                    <ArrowUpRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-tertiary" />
                    <span className="sr-only">{t.common.opensInNewTab}</span>
                  </a>
                ))}
              </AccountSubmenu>
            </div>
            <div className="border-t border-border p-1.5">
              <button
                onClick={() => void handleSignOut()}
                {...closeSubmenuOnHover}
                disabled={signingOut}
                className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-[13px] text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-60"
              >
                {signingOut ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <LogOut className="h-4 w-4" strokeWidth={1.8} />
                )}
                {t.nav.signOut}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
