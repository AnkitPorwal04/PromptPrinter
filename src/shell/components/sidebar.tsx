"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { m, useReducedMotion } from "framer-motion";
import { Plus, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Logo, LogoMark } from "@/shared/brand/logo";
import { NewProjectButton } from "@/features/projects/components/new-project";
import { CommandPalette } from "@/shell/components/command-palette";
import { AccountMenu, type AccountProps } from "@/shell/components/account-menu";
import { Rail } from "@/shell/components/sidebar-rail";
import { TabSwitcher } from "@/shell/components/tab-switcher";
import {
  ACTIVE_ROW,
  INACTIVE_ROW,
  ChatNavList,
  ProjectNavList,
  navTab,
  type SidebarChat,
  type SidebarProject,
} from "@/shell/components/nav-lists";
import { cn } from "@/shared/lib/utils";
import { isModalOpen } from "@/shared/ui/dialog";
import { useSidebarCollapse, SIDEBAR_COOKIE } from "@/shell/hooks/use-sidebar-collapse";
import { useNavShortcuts } from "@/shell/hooks/use-nav-shortcuts";
import { matchesShortcut } from "@/shell/lib/shortcuts";
import {
  useSidebarResize,
  SIDEBAR_WIDTH_COOKIE,
  MIN_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  DEFAULT_SIDEBAR_WIDTH,
} from "@/shell/hooks/use-sidebar-resize";
import { useT } from "@/shared/i18n/provider";
import { fmt } from "@/shared/i18n/format";

// The sidebar is a product surface, not a link list (REDESIGN.md, Phase 1):
// the two nav destinations (Chats, Projekte) double as section headers, and the
// user's actual work, recent chats, pinned + recent projects, lives directly
// beneath them. Collapsed it becomes a quiet icon rail. The collapse/resize
// interaction logic itself lives in use-sidebar-collapse.ts/use-sidebar-
// resize.ts, this file only renders and re-exports their public constants.
// The account menu at the bottom (account-menu.tsx) and the
// global ⌘K command palette also live here now, both used to live in a
// separate Topbar that was pure chrome (search bar, notification stub, account
// dropdown) above the page content; removed in favor of this leaner shell.

export type { SidebarChat, SidebarProject };
export { SIDEBAR_COOKIE, SIDEBAR_WIDTH_COOKIE, MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH, DEFAULT_SIDEBAR_WIDTH };
// Pill switcher (tab-switcher.tsx) and row style (nav-lists.tsx) stay reachable from here.
export { TabSwitcher, ACTIVE_ROW, INACTIVE_ROW };

const COLLAPSED_WIDTH = 68;

export function Sidebar({
  initialCollapsed,
  initialWidth,
  chats,
  projects,
  email = "",
  isAdmin = false,
  displayName,
}: {
  initialCollapsed: boolean;
  initialWidth: number;
  chats: SidebarChat[];
  projects: SidebarProject[];
  email?: string;
  isAdmin?: boolean;
  displayName?: string | null;
}) {
  const pathname = usePathname();
  const reduceMotion = useReducedMotion();
  const { collapsed, toggle } = useSidebarCollapse(initialCollapsed);
  const { width, dragging, onPointerDown, onPointerMove, onPointerUp, onKeyDown } =
    useSidebarResize(initialWidth);
  // First paint must match the server exactly; content fades only on toggles.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // The current width as a CSS variable at the root: a `position: fixed` element beside it (the settings' storage bar) needs it,
  // also while dragging and collapsing, and reads `var(--sidebar-w, <fallback>)`, without props or a context of its own.
  useEffect(() => {
    document.documentElement.style.setProperty(
      "--sidebar-w",
      `${collapsed ? COLLAPSED_WIDTH : width}px`
    );
  }, [collapsed, width]);

  const [cmdOpen, setCmdOpen] = useState(false);

  // Ctrl/⌘ + K opens the command palette from anywhere in the app and closes the open one again, as in other programs with a
  // palette. The bar is visible only from md, the listener doesn't need this limit anyway.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!matchesShortcut(e, { key: "k", shift: false })) return;
      e.preventDefault();
      // Under another open dialog the palette would open hidden and take its keyboard. The open palette counts as a dialog itself, so
      // its own state decides first.
      const modalOpen = isModalOpen();
      setCmdOpen((open) => (open ? false : !modalOpen));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Ctrl/⌘ + comma and co. for the account menu destinations. Registered here and only here: the sidebar is mounted exactly once in
  // every (app) layout (hidden by CSS on mobile, but mounted), a second listener in the mobile drawer would trigger every navigation twice.
  useNavShortcuts();

  const t = useT();
  const accountProps = { email, isAdmin, displayName };

  return (
    <aside
      style={{ width: collapsed ? COLLAPSED_WIDTH : width }}
      className={cn(
        "sidebar-glow sticky top-0 hidden h-screen shrink-0 flex-col overflow-hidden border-r border-border md:flex",
        !dragging &&
          "transition-[width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"
      )}
    >
      <div
        className={cn(
          "relative flex items-center pb-4 pt-5",
          collapsed ? "flex-col gap-3" : "justify-between pl-5 pr-3"
        )}
      >
        <Link
          href="/chats"
          className="inline-flex"
          aria-label={t.shell.homeLink}
        >
          {collapsed ? <LogoMark size={26} /> : <Logo accentWordmark />}
        </Link>
        <button
          type="button"
          onClick={toggle}
          aria-label={collapsed ? t.shell.expandSidebar : t.shell.collapseSidebar}
          aria-keyshortcuts="Control+B Meta+B"
          title={fmt(t.shell.toggleSidebarTitle, { shortcut: `${t.shell.ctrlKey}/⌘ B` })}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
        >
          {collapsed ? (
            <PanelLeftOpen className="h-4 w-4" strokeWidth={1.8} />
          ) : (
            <PanelLeftClose className="h-4 w-4" strokeWidth={1.8} />
          )}
        </button>
        {/* A soft, fading wash instead of a ruled line, a hard border here
            read as technical chrome; this grounds the header zone the same
            way without a hard edge. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-4 bottom-0 h-px bg-linear-to-r from-transparent via-border to-transparent"
        />
      </div>

      <m.div
        key={collapsed ? "rail" : "full"}
        initial={mounted && !reduceMotion ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.18, delay: 0.06 }}
        className="flex min-h-0 flex-1 flex-col"
      >
        {collapsed ? (
          <Rail pathname={pathname} {...accountProps} />
        ) : (
          <Full pathname={pathname} chats={chats} projects={projects} {...accountProps} />
        )}
      </m.div>

      {/* Drag-to-resize handle, invisible at rest (VS Code/Linear-style),
          a thin accent line on hover/focus/drag. Hit area (w-2) is wider than
          the visible line (w-px) so it's easy to grab without looking heavy.
          Collapsed rail has a fixed width, nothing to resize, so this only
          renders expanded. */}
      {!collapsed && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t.shell.sidebarWidth}
          aria-valuenow={Math.round(width)}
          aria-valuemin={MIN_SIDEBAR_WIDTH}
          aria-valuemax={MAX_SIDEBAR_WIDTH}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
          className="group absolute inset-y-0 right-0 z-10 w-2 cursor-col-resize touch-none outline-hidden"
        >
          <span
            aria-hidden
            className={cn(
              "absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors duration-150",
              "group-hover:bg-border-strong group-focus-visible:bg-accent",
              dragging && "bg-accent!"
            )}
          />
        </div>
      )}

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </aside>
  );
}

// ─── Expanded: sections ARE the navigation, recents are the content ─────────

function Full({
  pathname,
  chats,
  projects,
  ...account
}: {
  pathname: string;
  chats: SidebarChat[];
  projects: SidebarProject[];
} & AccountProps) {
  // Which list is visible follows the address, not a state of its own: a direct link into a project and back/forward then fit by themselves.
  const tab = navTab(pathname);
  const t = useT();

  return (
    <>
      <div className="flex-1 overflow-y-auto px-3 pb-4 pt-4">
        <TabSwitcher tab={tab} />

        <div>
          {tab === "chats" ? (
            <>
              <Link
                href="/chats/new"
                className="mx-1 mb-5 flex h-9 items-center justify-center gap-2 rounded-lg border border-border bg-transparent text-[13px] font-medium text-foreground/90 transition-colors duration-200 hover:border-border-strong hover:bg-surface-hover active:scale-[0.98]"
              >
                <Plus className="h-[15px] w-[15px]" strokeWidth={2} />
                {t.nav.newChat}
              </Link>
              <div className="space-y-0.5">
                <ChatNavList items={chats} pathname={pathname} rowClassName="py-[7px] text-[13px]" />
              </div>
            </>
          ) : (
            <>
              {/* Same border/size/position as "Neuer Chat" above, a project
                  and a chat are started the same way, they should look it. */}
              <NewProjectButton
                variant="bar"
                className="mx-1 mb-5 flex h-9 w-[calc(100%-0.5rem)] items-center justify-center gap-2 rounded-lg border border-border bg-transparent text-[13px] font-medium text-foreground/90 transition-colors duration-200 hover:border-border-strong hover:bg-surface-hover active:scale-[0.98]"
              />
              <div className="space-y-0.5">
                <ProjectNavList items={projects} pathname={pathname} rowClassName="py-[7px] text-[13px]" />
              </div>
            </>
          )}
        </div>
      </div>

      <div className="border-t border-border p-3">
        <AccountMenu collapsed={false} {...account} />
      </div>
    </>
  );
}
