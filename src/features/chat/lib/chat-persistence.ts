import { truncate, MAX_ASSISTANT_MESSAGE_CHARS } from "@/shared/lib/chat-limits";
import { captureError } from "@/shared/lib/observability";
import type { ChatRequest } from "@/shared/lib/schemas";
import type { createClient } from "@/server/supabase/server";
import { orThrow } from "@/server/supabase/query";
import {
  collectAttachmentPaths,
  removeStoredObjects,
  storeAttachments,
  type ValidatedAttachment,
} from "@/features/chat/lib/attachment-store";
import type { AttachmentRecord } from "@/features/chat/lib/attachment-model";

// Persistence of a chat turn for /api/chat, in two halves.
//
// Why two halves: `persistTurn` used to write the user message AND the reply together after the stream had run completely. Whoever
// closed the tab while Finn was still writing lost the whole turn, including their own question that had been typed for minutes. It
// was never in the database; the process that should have written it was exactly the one that closing ended.
//
// Now: `openTurn()` before the model call (conversation + question), `completeTurn()` after it (reply). That changes the order, not
// the data model: no new column, no new table, only a state that didn't exist before: a question without a reply.
//
// The new state, and who catches it. A conversation can now end with a user message. Three places carry that:
//   * The read page renders the history as it comes: a last question without a reply is exactly what happened and is shown that way.
//   * `collapseConsecutiveRoles` in route.ts merges two consecutive user turns before they go to a provider: Anthropic strictly
//     requires alternating roles.
//   * The usage counter counts `role = 'assistant'`, so an aborted turn still costs nothing.
//
// Why there is still a rollback: on a PROVIDER error the interface rolls the question back and restores the input. If the row stayed,
// display and database would drift apart: after a reload the question would be back, and the sidebar would hold a chat consisting
// only of it. `rollbackTurn()` cleans up exactly this case, not the tab close, because there the question staying is the point.

/** What `openTurn` leaves behind and what `rollbackTurn` needs. */
export type OpenedTurn = {
  conversationId: string;
  /** Row id of the question just written: `null` when regenerating, where none was written because the question was already there. */
  userMessageId: string | null;
  /**
   * Was the conversation created in THIS request? Only then may a rollback delete it too: otherwise a failed turn would clear away a
   * long-existing chat.
   */
  createdConversation: boolean;
  /**
   * The attachments stored in THIS turn (empty if none came). rollbackTurn needs their paths so a rolled-back question doesn't leave
   * its files in the bucket.
   */
  attachments: AttachmentRecord[];
};

/**
 * Writes conversation and question before the model is even asked.
 *
 * Returns the conversation id so the route can send it to the client at once (SSE event `meta`): a reload in the middle of the stream
 * thereby lands in the right chat instead of on `/chats/new`.
 */
export async function openTurn(
  supabase: NonNullable<Awaited<ReturnType<typeof createClient>>>,
  userId: string,
  input: ChatRequest,
  // Explicit, ownership-verified project id — never read
  // input.projectId directly here, that's the unverified value straight off
  // the wire. Callers pass the value buildProjectContext already confirmed
  // exists and belongs to this user (or null, for a global chat / an
  // unowned-or-missing project, which this treats identically).
  verifiedProjectId: string | null,
  // The checked attachments of the new message (attachment-store.ts). Not passed when regenerating: there is no new message there.
  uploads: readonly ValidatedAttachment[] = []
): Promise<OpenedTurn> {
  // The client appends the user message before posting, so the last entry is
  // always the new user turn. route.ts enforces this as a real validation
  // step before calling here — this was
  // previously an unchecked assumption, storing whatever role the wire
  // carried in that position. Asserted again here, not just documented,
  // since this function's own contract depends on it regardless of what its
  // one current caller happens to guarantee.
  const newUser = input.messages[input.messages.length - 1];
  if (!newUser || newUser.role !== "user") {
    throw new Error("openTurn: last message must be role 'user'");
  }

  // When regenerating, the question is already in the database: it is only sent to the model once more. A second insert would have it
  // in the chat twice.
  const isRegenerate = Boolean(input.replaceMessageId);

  let conversationId = input.conversationId ?? null;
  let createdConversation = false;

  // Confirm the caller still owns the passed conversation (RLS scopes the
  // select to the owner); if it's gone or not theirs, start a fresh one.
  if (conversationId) {
    // A read error is NOT "doesn't exist": the turn would otherwise create a new conversation, and the running chat would silently split.
    // It throws, the route answers 503.
    const { data: existing } = orThrow(
      await supabase
        .from("conversations")
        .select("id")
        .eq("id", conversationId)
        .eq("user_id", userId)
        .maybeSingle(),
      "conversations"
    );
    if (!existing) conversationId = null;
  }

  if (!conversationId) {
    const title = deriveTitle(input.messages[0]?.content ?? "");
    const { data: created, error } = await supabase
      .from("conversations")
      .insert({
        user_id: userId,
        title,
        project_id: verifiedProjectId,
        source_prompt_id: await ownSourcePrompt(supabase, userId, input.fromPromptId),
      })
      .select("id")
      .single();
    if (error) throw error;
    const id = created?.id as string | undefined;
    if (!id) throw new Error("conversation insert returned no id");
    conversationId = id;
    createdConversation = true;
  } else {
    // Continued chat, bump updated_at so it sorts to the top of the list.
    await supabase
      .from("conversations")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", conversationId)
      .eq("user_id", userId);
  }

  if (isRegenerate) {
    // Nothing to write. `userMessageId` stays empty so a rollback doesn't hit a foreign row; when regenerating there is nothing to roll
    // back anyway, the question was already there.
    return { conversationId, userMessageId: null, createdConversation, attachments: [] };
  }

  const { data: inserted, error: msgErr } = await supabase
    .from("messages")
    .insert({
      conversation_id: conversationId,
      user_id: userId,
      role: newUser.role,
      content: newUser.content,
    })
    .select("id")
    .single();
  if (msgErr) throw msgErr;

  const userMessageId = inserted?.id as string | undefined;
  if (!userMessageId) throw new Error("message insert returned no id");

  // The attachments belong to the question: only now, with the row they point to in place. If storing fails, the question doesn't
  // exist without its files (a message referring to a missing image would be a different message), so it goes away again.
  // storeAttachments cleans up what it had already stored itself.
  let attachments: AttachmentRecord[] = [];
  if (uploads.length > 0) {
    try {
      attachments = await storeAttachments({
        userId,
        conversationId,
        messageId: userMessageId,
        attachments: uploads,
      });
    } catch (err) {
      await rollbackTurn(supabase, userId, {
        conversationId,
        userMessageId,
        createdConversation,
        attachments: [],
      });
      throw err;
    }
  }

  return { conversationId, userMessageId, createdConversation, attachments };
}

/**
 * Deletes the replaced reply, only AFTER the new one is stored.
 *
 * The order is the whole point: the other way round, a failed provider call would leave the user with neither. Narrowed to owner AND
 * conversation, so an invented id hits either the own row or none.
 *
 * Best effort: if the old reply stays, the user sees two replies after a reload: annoying, but better than an abort after a turn
 * that already succeeded.
 */
export async function dropReplacedReply(
  supabase: NonNullable<Awaited<ReturnType<typeof createClient>>>,
  userId: string,
  conversationId: string,
  messageId: string
): Promise<void> {
  try {
    await supabase
      .from("messages")
      .delete()
      .eq("id", messageId)
      .eq("conversation_id", conversationId)
      .eq("user_id", userId)
      .eq("role", "assistant");
  } catch {
    // siehe oben: best effort
  }
}

/**
 * Attaches the reply to an already opened turn.
 *
 * Also called on abort with partial text: what was already there belongs stored, otherwise a "stop" loses half the prompt.
 *
 * Returns the real row id: the route passes it in the `done` event to the client, which replaces its optimistically assigned
 * `randomId()` id with it. Without that, "Regenerate"/"Edit" would send an invented id as `replaceMessageId`/`supersededMessageIds`,
 * `dropReplacedReply`/`dropSupersededMessages` would never hit a real row, and the old reply would stay next to the new one after
 * every reload; counted live: 4 messages became 5.
 */
export async function completeTurn(
  supabase: NonNullable<Awaited<ReturnType<typeof createClient>>>,
  userId: string,
  conversationId: string,
  reply: string
): Promise<string> {
  // Never store a reply the request contract couldn't accept back: it would be replayed on the next turn and fail validation,
  // which would kill the chat for good. The provider's own max_tokens keeps real replies far below this, so it only fires for a BYOK
  // custom endpoint that ignores it, and there a truncated stored reply beats an unusable chat. The client keeps the untruncated text
  // it already rendered.
  const storedReply = truncate(reply, MAX_ASSISTANT_MESSAGE_CHARS);
  const { data: inserted, error } = await supabase
    .from("messages")
    .insert({
      conversation_id: conversationId,
      user_id: userId,
      role: "assistant",
      content: storedReply,
    })
    .select("id")
    .single();
  if (error) throw error;
  const id = inserted?.id as string | undefined;
  if (!id) throw new Error("message insert returned no id");
  return id;
}

/**
 * Clears away the rows an edited question has overtaken.
 *
 * The same order rule as dropReplacedReply: only once the new turn is in place. A failed provider call must not delete any history.
 *
 * Narrowed to owner AND conversation: an invented list therefore hits at most own rows of the same chat, never foreign ones.
 *
 * Best effort like the other cleanup steps: if something stays, the user sees a history that is too long, which is much more harmless
 * than an abort after a turn that already succeeded.
 */
export async function dropSupersededMessages(
  supabase: NonNullable<Awaited<ReturnType<typeof createClient>>>,
  userId: string,
  conversationId: string,
  messageIds: string[]
): Promise<void> {
  if (messageIds.length === 0) return;
  try {
    // The paths BEFORE deleting: afterwards the rows (and with them the paths) are gone, and the objects would stay as orphans in the
    // bucket. An edited message's attachments are already attached to its new version at this point (adoptAttachments) and aren't
    // included. Without paths the objects stay in the bucket, but deleting the messages doesn't fail because of that.
    const paths = await collectAttachmentPaths(supabase, userId, conversationId, messageIds).catch((err) => {
      captureError("chat.attachment_paths_failed", err, { userId, conversationId });
      return [] as string[];
    });
    const { error } = await supabase
      .from("messages")
      .delete()
      .in("id", messageIds)
      .eq("conversation_id", conversationId)
      .eq("user_id", userId);
    // Remove objects only if the rows are really gone: on an error they are still there and point to these files.
    if (!error) await removeStoredObjects(paths);
  } catch {
    // siehe oben: best effort
  }
}

/**
 * Rolls back an opened turn when the provider call has failed.
 *
 * Explicitly do NOT call on tab close: there the question staying is exactly the point of the two-half persistence.
 *
 * Best effort: if deleting fails, a question without a reply stays. Unlovely but harmless, and much better than an exception that
 * aborts the already failed turn a second time.
 */
export async function rollbackTurn(
  supabase: NonNullable<Awaited<ReturnType<typeof createClient>>>,
  userId: string,
  opened: OpenedTurn
): Promise<void> {
  try {
    let error: unknown = null;
    if (opened.createdConversation) {
      // Takes the message (and its attachment rows) with it by ON DELETE CASCADE.
      ({ error } = await supabase
        .from("conversations")
        .delete()
        .eq("id", opened.conversationId)
        .eq("user_id", userId));
    } else if (opened.userMessageId) {
      ({ error } = await supabase
        .from("messages")
        .delete()
        .eq("id", opened.userMessageId)
        .eq("user_id", userId));
    } else {
      // When regenerating no question was written, so there is nothing to roll back here either.
      return;
    }
    // The files go with the row, but only if the row is really gone: objects are the only thing the cascade doesn't take.
    if (!error) await removeStoredObjects(opened.attachments.map((a) => a.storagePath));
  } catch {
    // siehe oben: best effort
  }
}

/**
 * The origin of a new chat from "Use as starting point", only if the prompt belongs to this account (RLS plus `user_id`), otherwise
 * null. The policy on conversations checks the same; without this query a foreign id would fail the creation and with it the whole
 * turn, instead of continuing quietly without an origin.
 */
async function ownSourcePrompt(
  supabase: NonNullable<Awaited<ReturnType<typeof createClient>>>,
  userId: string,
  promptId: string | undefined
): Promise<string | null> {
  if (!promptId) return null;
  const { data } = orThrow(
    await supabase.from("saved_prompts").select("id").eq("id", promptId).eq("user_id", userId).maybeSingle(),
    "saved_prompts"
  );
  return data?.id ?? null;
}

// A short, single-line title derived from the opening message.
function deriveTitle(text: string): string {
  const clean = text.trim().replace(/\s+/g, " ");
  if (!clean) return "Neuer Chat";
  return clean.length > 60 ? `${clean.slice(0, 57)}…` : clean;
}
