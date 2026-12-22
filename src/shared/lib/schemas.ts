import { z } from "@/shared/lib/zod";
import {
  MAX_ASSISTANT_MESSAGE_CHARS,
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_ATTACHMENTS_REQUEST_BYTES,
  MAX_TRANSCRIPT_MESSAGES,
  MAX_USER_MESSAGE_CHARS,
} from "@/shared/lib/chat-limits";
import { storableText } from "@/shared/lib/storable-text";

// Chat pack: a multi-turn conversation. `messages` is the running transcript
// the client replays on every turn (the route itself stays stateless).
//
// Split by role rather than one shared shape: the two directions are bounded by
// completely different things — a user message by what someone can reasonably
// type, an assistant message by the model's own output budget, which is several
// times larger. Sharing one ceiling meant a long (i.e. good) reply failed
// validation the moment it was replayed, killing the chat for good. See
// MAX_ASSISTANT_MESSAGE_CHARS for the full story.

// An attachment as it arrives with the NEW message: the bytes themselves, as Base64 in the JSON. The route checks the content
// (magic bytes, text encoding, sizes, attachment-store.ts), here stand only the shape and a rough upper limit: Base64 is 4/3 as
// long as the raw bytes, so the character count may never lie above the allowed sum, the route does the exact recount. That way an
// absurd body fails in the schema and not only after decoding.
export const attachmentUploadSchema = z.object({
  name: z.string().trim().min(1).max(512),
  mediaType: z.string().max(100),
  data: z.string().min(1).max(Math.ceil((MAX_ATTACHMENTS_REQUEST_BYTES * 4) / 3) + 8),
});

export const chatMessageSchema = z.discriminatedUnion("role", [
  z.object({
    role: z.literal("user"),
    content: z.string().overwrite(storableText).trim().min(1, "Leere Nachricht.").max(MAX_USER_MESSAGE_CHARS),
    // The row ID under which the client knows this message. Older messages don't carry their attachments along that way, the server
    // looks them up itself through this ID (owner and conversation checked). An invented or no UUID only means "no attachments", never
    // an error: `.catch` turns an invalid value into `undefined` instead of discarding the whole request (messages from this session
    // briefly carry a client-side ID, see randomId()).
    id: z.guid().optional().catch(undefined),
    // Evaluated only on the LAST message of a request, older ones carry nothing (the route ignores them there).
    attachments: z.array(attachmentUploadSchema).max(MAX_ATTACHMENTS_PER_MESSAGE).optional(),
  }),
  z.object({
    role: z.literal("assistant"),
    content: z.string().overwrite(storableText).trim().min(1, "Leere Nachricht.").max(MAX_ASSISTANT_MESSAGE_CHARS),
  }),
]);

export const chatRequestSchema = z.object({
  // Set once the conversation has been persisted; the client echoes it back on
  // every following turn so the route appends to the same row instead of
  // creating a new chat each time. Absent on the very first turn.
  conversationId: z.guid().optional(),
  // Present when the chat refines a specific project's build packet (Code mode).
  // The route loads that project's context and links the conversation to it.
  projectId: z.guid().optional(),
  // Only on the first turn of a chat from "Use as starting point" (?from=): the saved prompt it arose from. openTurn checks the owner
  // and sets conversations.source_prompt_id, by which saving later recognises a new version. The CLI never sends the field.
  fromPromptId: z.guid().optional(),
  // Not a wall: /api/chat clamps an over-long transcript down to the newest
  // MAX_TRANSCRIPT_MESSAGES entries before it ever gets here, so exceeding this
  // is normalized away rather than rejected. See chat-limits.ts for why that
  // matters (a chat past the old cap of 50 was permanently unusable).
  messages: z.array(chatMessageSchema).min(1).max(MAX_TRANSCRIPT_MESSAGES),
  /**
   * "Regenerate this reply": the row ID of the previous assistant reply that is to be replaced.
   *
   * It acts in exactly two places, and both follow from one consideration: when regenerating, the question is already in the database.
   *   1. openTurn does NOT write it a second time (otherwise the chat would have it twice).
   *   2. The old reply is deleted only AFTER the new one is stored. The other way round a failed provider call would be costly: the
   *      old reply gone, the new one never arrived.
   *
   * An invented value costs nothing: the delete is restricted to owner and conversation, so it hits either the own row or none.
   */
  replaceMessageId: z.guid().optional(),
  /**
   * "Edit this message": the row IDs that are superseded by this turn: the old version of the question and everything that followed.
   *
   * Editing in the chat always means: from here anew. Everything after the changed question refers to a question that no longer
   * exists in this form, and leaving it would give a history that contradicts itself.
   *
   * As with `replaceMessageId` the old falls away only AFTER the new stands: a failed provider call must not delete a history. The
   * list comes from the client because only it knows from which point was edited; the delete is still restricted to owner and
   * conversation, so an invented list hits at most own rows of the same chat.
   */
  supersededMessageIds: z.array(z.guid()).max(MAX_TRANSCRIPT_MESSAGES).optional(),
  /**
   * "Edit this message" with attachments: the row ID of the message whose attachments the edited version takes over.
   *
   * Only the text is edited, the files stay attached. They are NOT uploaded again (the browser mostly no longer has the bytes), but
   * point to the new message after the successful turn. Only then, as with `supersededMessageIds`: if the provider call fails, the
   * old message stays untouched with its attachments.
   */
  inheritAttachmentsFrom: z.guid().optional(),
});

export type ChatRequest = z.infer<typeof chatRequestSchema>;
export type ChatMessage = z.infer<typeof chatMessageSchema>;
