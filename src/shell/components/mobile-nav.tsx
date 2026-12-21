"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { m, AnimatePresence } from "framer-motion";
import {
  Menu,
  X,
  Plus,
  LogOut,
  Loader2,
  Info,
  ChevronDown,
  ArrowUpRight,
  Globe,
  Check,
} from "lucide-react";
import { Logo } from "@/shared/brand/logo";
import { NewProjectButton } from "@/features/projects/components/new-project";
import {
  ACTIVE_ROW,
  INACTIVE_ROW,
  ChatNavList,
  ProjectNavList,
  navTab,
  type SidebarChat,
  type SidebarProject,
} from "@/shell/components/nav-lists";
import { TabSwitcher } from "@/shell/components/tab-switcher";
import { learnMoreLinks, secondaryNav } from "@/shell/lib/nav";
import { createClient } from "@/shared/supabase/client";
import { cn } from "@/shared/lib/utils";
import { useModal } from "@/shared/ui/dialog";
import { useLocale, useT } from "@/shared/i18n/provider";
import { LOCALES, LOCALE_NAMES } from "@/shared/i18n/locales";
import { useChangeLocale } from "@/shared/i18n/use-change-locale";

// From this width (Tailwind's `md`) the sidebar is there, and the drawer along with the menu button is gone through `md:hidden`.
const DESKTOP_QUERY = "(min-width: 768px)";

// The navigation below `md`: there the sidebar is missing, the drawer is the only way between the areas. It shows the same lists
// (nav-lists.tsx) and the same switcher (tab-switcher.tsx) as it.
export function MobileNav({
  chats,
  projects,
}: {
  chats: SidebarChat[];
  projects: SidebarProject[];
}) {
  const t = useT();
  const locale = useLocale();
  const { change: changeLocale, pending: localePending } = useChangeLocale();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  // "Learn more" unfolds here in the list instead of at the side as on desktop: in the narrow drawer there is no room beside the menu.
  const [learnMoreOpen, setLearnMoreOpen] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  // The drawer is `fixed inset-0`, but sits in the source inside the sticky header bar with `backdrop-blur-sm`. Every ancestor with
  // `backdrop-filter` makes itself the reference frame for `fixed`: the drawer was thus only as high as the bar (56 px) and the menu
  // unusable on the phone. So it hangs on `document.body`, like the dialogs (shared/ui/dialog.tsx).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // The drawer is a modal window: focus goes to the close button, Tab stays inside, Escape closes.
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useModal({ open, containerRef: drawerRef, initialFocusRef: closeRef, onClose: () => setOpen(false) });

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

  const tab = navTab(pathname);

  // Close whenever the route changes (e.g. after tapping a link).
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // While it is open, the page behind doesn't scroll.
  useEffect(() => {
    if (!open) return;
    // If the window becomes wide with the drawer open, it disappears only through CSS. It must then close, otherwise the page stays locked for scrolling.
    const desktop = window.matchMedia(DESKTOP_QUERY);
    function onWidth(e: MediaQueryListEvent) {
      if (e.matches) setOpen(false);
    }
    desktop.addEventListener("change", onWidth);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      desktop.removeEventListener("change", onWidth);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t.shell.openMenu}
        aria-expanded={open}
        className="touch-hit relative md:hidden h-9 w-9 shrink-0 rounded-lg border border-border bg-surface flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-surface-hover transition-colors"
      >
        <Menu className="h-4 w-4" strokeWidth={1.8} />
      </button>

      {mounted &&
        createPortal(
      <AnimatePresence>
        {open && (
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label={t.shell.menuDialog}
            tabIndex={-1}
            className="md:hidden fixed inset-0 z-60 focus:outline-hidden"
          >
            <m.button
              // For the mouse; with the keyboard Escape and the button in the head close.
              tabIndex={-1}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              aria-label={t.shell.closeMenu}
              onClick={() => setOpen(false)}
              className="absolute inset-0 cursor-default bg-black/60 backdrop-blur-xs"
            />
            <m.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 38 }}
              className="absolute left-0 top-0 bottom-0 w-[280px] max-w-[82vw] flex flex-col border-r border-border bg-surface-raised"
            >
              <div className="flex items-center justify-between px-5 py-5 border-b border-border">
                <Link href="/chats" className="inline-flex" onClick={() => setOpen(false)}>
                  <Logo />
                </Link>
                <button
                  ref={closeRef}
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label={t.shell.closeMenu}
                  className="touch-hit relative h-8 w-8 rounded-lg border border-border bg-surface flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-surface-hover transition-colors"
                >
                  <X className="h-4 w-4" strokeWidth={1.8} />
                </button>
              </div>

              <div className="px-3 py-4 flex-1 overflow-y-auto">
                <TabSwitcher tab={tab} />

                {tab === "chats" ? (
                  <>
                    <Link
                      href="/chats/new"
                      onClick={() => setOpen(false)}
                      className="flex items-center justify-center gap-2 mb-4 mx-1 h-10 rounded-lg bg-accent text-[13px] font-medium text-accent-foreground hover:bg-accent/90 active:scale-[0.97] transition-all duration-200"
                    >
                      <Plus className="h-4 w-4" strokeWidth={2} />
                      {t.nav.newChat}
                    </Link>
                    <nav aria-label={t.nav.chats} className="space-y-0.5">
                      <ChatNavList
                        items={chats}
                        pathname={pathname}
                        rowClassName="py-[9px] text-[14px]"
                        onNavigate={() => setOpen(false)}
                      />
                    </nav>
                  </>
                ) : (
                  <>
                    {/* Same size/fill/position as "Neuer Chat" above, a
                        project and a chat are started the same way. */}
                    <NewProjectButton
                      variant="bar"
                      className="flex items-center justify-center gap-2 mb-4 mx-1 h-10 w-[calc(100%-0.5rem)] rounded-lg bg-accent text-[13px] font-medium text-accent-foreground hover:bg-accent/90 active:scale-[0.97] transition-all duration-200"
                    />
                    <nav aria-label={t.nav.projects} className="space-y-0.5">
                      <ProjectNavList
                        items={projects}
                        pathname={pathname}
                        rowClassName="py-[9px] text-[14px]"
                        onNavigate={() => setOpen(false)}
                      />
                    </nav>
                  </>
                )}

                <div className="my-5 h-px bg-border" />

                <nav aria-label={t.shell.accountNav} className="space-y-0.5">
                  {secondaryNav.map(({ labelKey, href, Icon }) => {
                    const active = pathname === href || pathname.startsWith(href + "/");
                    return (
                      <Link
                        key={href}
                        href={href}
                        onClick={() => setOpen(false)}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex items-center gap-3 h-10 px-3 rounded-md text-[14px] transition-colors",
                          active ? ACTIVE_ROW : INACTIVE_ROW
                        )}
                      >
                        <Icon className="h-4 w-4" strokeWidth={1.8} />
                        <span>{t.nav[labelKey]}</span>
                      </Link>
                    );
                  })}
                  {/* Language, as a collapsible group like "Learn more" below: in the narrow drawer there is no room beside the menu for a side panel. */}
                  <button
                    type="button"
                    aria-expanded={languageOpen}
                    aria-controls="mobile-language"
                    onClick={() => setLanguageOpen((v) => !v)}
                    className={cn(
                      "flex h-10 w-full items-center gap-3 rounded-md px-3 text-[14px] transition-colors",
                      INACTIVE_ROW
                    )}
                  >
                    <Globe className="h-4 w-4" strokeWidth={1.8} />
                    <span className="flex-1 text-left">{t.nav.language}</span>
                    <span className="text-[12.5px] text-tertiary">{LOCALE_NAMES[locale]}</span>
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 transition-transform duration-200",
                        languageOpen && "rotate-180"
                      )}
                    />
                  </button>
                  {languageOpen && (
                    <div id="mobile-language" className="space-y-0.5 pb-1 pl-7">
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
                            className={cn(
                              "flex h-9 w-full items-center gap-2 rounded-md px-3 text-left text-[13.5px] transition-colors",
                              active ? "text-foreground" : INACTIVE_ROW
                            )}
                          >
                            <span className="flex-1 truncate">{LOCALE_NAMES[code]}</span>
                            {active && <Check aria-hidden className="h-3.5 w-3.5 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <button
                    type="button"
                    aria-expanded={learnMoreOpen}
                    aria-controls="mobile-learn-more"
                    onClick={() => setLearnMoreOpen((v) => !v)}
                    className={cn(
                      "flex h-10 w-full items-center gap-3 rounded-md px-3 text-[14px] transition-colors",
                      INACTIVE_ROW
                    )}
                  >
                    <Info className="h-4 w-4" strokeWidth={1.8} />
                    <span className="flex-1 text-left">{t.nav.learnMore}</span>
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 transition-transform duration-200",
                        learnMoreOpen && "rotate-180"
                      )}
                    />
                  </button>
                  {learnMoreOpen && (
                    <div id="mobile-learn-more" className="space-y-0.5 pb-1 pl-7">
                      {learnMoreLinks.map((l) => (
                        <a
                          key={l.href}
                          href={l.href}
                          target="_blank"
                          rel="noopener"
                          className={cn(
                            "flex h-9 items-center gap-2 rounded-md px-3 text-[13.5px] transition-colors",
                            INACTIVE_ROW
                          )}
                        >
                          <span className="flex-1 truncate">{t.nav[l.labelKey]}</span>
                          <ArrowUpRight aria-hidden className="h-3.5 w-3.5 shrink-0" />
                          <span className="sr-only">{t.common.opensInNewTab}</span>
                        </a>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    disabled={signingOut}
                    className="flex h-10 w-full items-center gap-3 rounded-md px-3 text-[14px] text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-60"
                  >
                    {signingOut ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <LogOut className="h-4 w-4" strokeWidth={1.8} />
                    )}
                    <span>{t.nav.signOut}</span>
                  </button>
                </nav>
              </div>
            </m.aside>
          </div>
        )}
      </AnimatePresence>,
      document.body
        )}
    </>
  );
}
