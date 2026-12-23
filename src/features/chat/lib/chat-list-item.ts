import type { ChatListItem } from "@/features/chat/components/chat-list";

/** A row of `conversations` with its message count (`messages(count)`), as the chat lists read it. */
export type ChatListRow = {
  id: string;
  title: string;
  updated_at: string;
  messages: { count: number }[] | null;
};

export function toChatListItem(row: ChatListRow): ChatListItem {
  return {
    id: row.id,
    title: row.title,
    updatedAt: row.updated_at,
    messageCount: row.messages?.[0]?.count ?? 0,
  };
}
