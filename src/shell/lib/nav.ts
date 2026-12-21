import {
  MessageSquare,
  FolderKanban,
  Bookmark,
  Settings,
  Gauge,
  type LucideIcon,
} from "lucide-react";

import type { Shortcut } from "@/shell/lib/shortcuts";
import type { Messages } from "@/shared/i18n/messages/de";

/** A key in t.nav, the label comes from the dictionary of the active language. */
export type NavLabelKey = keyof Messages["nav"];

export type NavItem = {
  labelKey: NavLabelKey;
  href: string;
  Icon: LucideIcon;
  /** Global keyboard shortcut, see shortcuts.ts. Only the account menu destinations have one. */
  shortcut?: Shortcut;
};

// Single source of truth for the app navigation, shared by the desktop sidebar, the mobile drawer and the command palette so they
// can never drift apart.
// Two destinations and no home page of their own (REDESIGN.md, phase 1): under the switcher the sidebar itself shows the latest
// chats or the projects. Chats = the free workspace, projects = the workspaces with context.
export const primaryNav: NavItem[] = [
  { labelKey: "chats", href: "/chats", Icon: MessageSquare },
  { labelKey: "projects", href: "/projects", Icon: FolderKanban },
];

// The places of the own account, in the account menu, in the mobile drawer and in the command palette, each with a shortcut.
// "Saved prompts" stands here deliberately and not as a third pill in primaryNav: the pills choose between chat and workspace, a
// library of saved prompts is neither.
// "Usage" stands here for all accounts; the operating figures are a section of the same page, which it renders only for is_admin,
// so the menu needs no roles.
export const secondaryNav: NavItem[] = [
  { labelKey: "settings", href: "/settings", Icon: Settings, shortcut: { key: ",", shift: false } },
  { labelKey: "usage", href: "/usage", Icon: Gauge, shortcut: { key: "u", shift: true } },
  { labelKey: "savedPrompts", href: "/prompts", Icon: Bookmark, shortcut: { key: "s", shift: true } },
];

// "Learn more": help and all legal texts, as a side submenu in the account menu and as a collapsible group in the mobile drawer.
// The terms carry their everyday name here, "Terms of use": that is what one searches for when wanting to know what one may do.
// The pages themselves stay English (legal texts, help), only the label in the menu follows the app language.
export const learnMoreLinks: { labelKey: NavLabelKey; href: string }[] = [
  { labelKey: "help", href: "/docs" },
  { labelKey: "terms", href: "/terms" },
  { labelKey: "usagePolicy", href: "/acceptable-use" },
  { labelKey: "privacy", href: "/privacy" },
  { labelKey: "cookies", href: "/cookies" },
  { labelKey: "imprint", href: "/legal-notice" },
];
