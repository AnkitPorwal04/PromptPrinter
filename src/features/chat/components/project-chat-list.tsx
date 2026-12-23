"use client";

import { useState } from "react";
import { ChatList, type ChatListItem } from "@/features/chat/components/chat-list";
import { LoadMore } from "@/shared/ui/load-more";
import { useLoadMore } from "@/shared/lib/use-load-more";
import { LIST_LOAD_LIMIT } from "@/shared/lib/chat-limits";
import { createClient } from "@/shared/supabase/client";
import { useT } from "@/shared/i18n/provider";
import { fmt } from "@/shared/i18n/format";
import { toChatListItem } from "@/features/chat/lib/chat-list-item";

/** `rows`, then what only `more` has. */
function merge(rows: ChatListItem[], more: ChatListItem[]): ChatListItem[] {
  const known = new Set(rows.map((row) => row.id));
  return [...rows, ...more.filter((row) => !known.has(row.id))];
}

/** The chats of a project: the newest from the server, older ones on request. */
export function ProjectChatList({
  chats,
  hasMore,
  userId,
  projectId,
}: {
  chats: ChatListItem[];
  hasMore: boolean;
  userId: string;
  projectId: string;
}) {
  const t = useT();
  // Everything read so far, the first page included: when the server delivers that anew after a rename, its last row can have
  // slipped out. The fresh rows from the server win.
  const [read, setRead] = useState<ChatListItem[]>([]);
  const shown = merge(chats, read);

  const more = useLoadMore({
    loaded: shown.length,
    hasMore,
    pageSize: LIST_LOAD_LIMIT,
    read: (from, to) =>
      createClient()
        .from("conversations")
        .select("id, title, updated_at, messages(count)")
        .eq("project_id", projectId)
        .eq("user_id", userId)
        .order("updated_at", { ascending: false })
        .order("id")
        .range(from, to),
    onRows: (rows) => setRead((previous) => merge(merge(chats, previous), rows.map(toChatListItem))),
  });

  return (
    <>
      <ChatList
        chats={shown}
        userId={userId}
        basePath={`/projects/${projectId}/chats`}
        onRenamed={(id, title) => setRead((rows) => rows.map((row) => (row.id === id ? { ...row, title } : row)))}
        onDeleted={(id) => setRead((rows) => rows.filter((row) => row.id !== id))}
      />
      <LoadMore more={more} note={fmt(t.pages.workspace.truncated, { count: shown.length })} />
    </>
  );
}
