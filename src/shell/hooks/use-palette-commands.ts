"use client";

import "client-only";

import { useMemo } from "react";
import { Bookmark, FolderKanban, MessageSquare } from "lucide-react";
import { primaryNav, secondaryNav } from "@/shell/lib/nav";
import { usePaletteItems } from "@/shell/hooks/use-palette-items";
import { usePaletteActions, type PaletteCommand } from "@/shell/hooks/use-palette-actions";
import { rankMatches } from "@/shared/lib/fuzzy-match";
import { openPromptHref } from "@/shared/lib/open-prompt";
import { useT } from "@/shared/i18n/provider";

/** Keeps every group together under its one heading. The group with the best hit comes first. */
function inGroups(commands: PaletteCommand[]): PaletteCommand[] {
  const groups = new Map<string, PaletteCommand[]>();
  for (const command of commands) groups.set(command.group, [...(groups.get(command.group) ?? []), command]);
  return [...groups.values()].flat();
}

/** The rows of the command palette for `query`: pages, actions, chats, projects and saved prompts. */
export function usePaletteCommands({
  open,
  query,
  go,
  ...actionOptions
}: { open: boolean; query: string } & Parameters<typeof usePaletteActions>[0]) {
  const t = useT();
  const { projects, chats, prompts, searching, searchFailed } = usePaletteItems(open, query);
  const actions = usePaletteActions({ go, ...actionOptions });

  const results = useMemo(() => {
    // Derive the page commands from the same nav source the sidebar + mobile drawer
    // use, so the palette can never drift out of sync (labels, icons, presence).
    const pages: PaletteCommand[] = [...primaryNav, ...secondaryNav].map((n) => ({
      id: n.href,
      label: t.nav[n.labelKey],
      group: t.palette.groupPages,
      Icon: n.Icon,
      perform: () => go(n.href),
      shortcut: n.shortcut,
    }));
    const chatCommands: PaletteCommand[] = chats.map((c) => ({
      id: `chat-${c.id}`,
      label: c.title,
      group: t.palette.groupChats,
      Icon: MessageSquare,
      // A project chat lives at its workspace's own route, not /chats/[id].
      perform: () =>
        go(c.project_id ? `/projects/${c.project_id}/chats/${c.id}` : `/chats/${c.id}`),
    }));
    const projectCommands: PaletteCommand[] = projects.map((p) => ({
      id: `project-${p.id}`,
      label: p.name,
      group: t.palette.groupProjects,
      Icon: FolderKanban,
      perform: () => go(`/projects/${p.id}`),
    }));
    const promptCommands: PaletteCommand[] = prompts.map((p) => ({
      id: `prompt-${p.id}`,
      label: p.title ?? t.prompts.fallbackTitle,
      group: t.palette.groupPrompts,
      Icon: Bookmark,
      perform: () => go(openPromptHref(p.id)),
    }));
    const all = [...pages, ...actions, ...chatCommands, ...projectCommands, ...promptCommands];
    return inGroups(rankMatches(all, query, (command) => command.label));
  }, [actions, chats, projects, prompts, query, go, t]);

  return { results, searching, searchFailed };
}
