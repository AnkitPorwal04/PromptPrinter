import type { Msg } from "@/features/chat/lib/chat-wire";

// Replies the server reported as incomplete (`done.truncated`, shared/lib/chat-stream.ts). Nothing stores this (no column, no
// browser storage): the notice holds in this tab, also across the change from /chats/new to /chats/[id], which rebuilds the chat.
// After a page reload it is gone. It is remembered only in the browser (from the stream's events); on the server the set stays empty.
const truncatedIds = new Set<string>();

export function rememberTruncated(messageId: string): void {
  truncatedIds.add(messageId);
}

/** The history as it comes from the server, with the remembered notices. */
export function withTruncatedMarks(messages: Msg[] | undefined): Msg[] | undefined {
  return messages?.map((message) => (truncatedIds.has(message.id) ? { ...message, truncated: true } : message));
}
