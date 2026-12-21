import { llmConfig, type LlmMessage } from "@/server/llm";
import { problem } from "@/server/http/api-problem";
import { captureError } from "@/shared/lib/observability";
import { DatabaseReadError } from "@/server/supabase/query";
import { CHAT_SYSTEM_PROMPT } from "@/server/system-prompt";
import { buildProjectContext } from "@/features/projects/lib/project-context";
import { aboutMeBlock } from "@/shared/lib/about-me";
import { openTurn, type OpenedTurn } from "@/features/chat/lib/chat-persistence";
import type { ValidatedAttachment } from "@/features/chat/lib/attachment-store";
import { buildModelHistory } from "@/features/chat/lib/model-history";
import { collapseConsecutiveRoles, trimHistory } from "@/features/chat/lib/turn-transcript";
import type { ChatMessage, ChatRequest } from "@/shared/lib/schemas";
import type { Messages } from "@/shared/i18n/messages/de";
import type { Allowance } from "./allowance";
import type { SupabaseClient } from "./gate";

// Steps 5 to 6b of POST /api/chat: what the model gets to see (system prompt with project context), OPENING the turn in the
// database (before the model), and the history with attachments.

/**
 * Step 5: the system prompt, for a project chat with the project context. If reading the project fails, the step answers 503 and
 * returns the reservations: a read error is not "not found", the chat would otherwise run without project context and the
 * conversation would be withdrawn from the project.
 */
export async function buildSystemInstruction(args: {
  supabase: SupabaseClient;
  userId: string;
  input: ChatRequest;
  releaseReservations: Allowance["releaseReservations"];
  m: Messages["api"];
}): Promise<{ systemInstruction: string; verifiedProjectId: string | null } | Response> {
  const { supabase, userId, input, releaseReservations, m } = args;
  // 5. Build the system instruction. One system prompt for every chat now
  //    (CHAT_SYSTEM_PROMPT asks about the target tool itself in conversation;
  //    the picker that used to send it was removed on 23.09.2026, the model
  //    ignored it anyway); the request/stored conversation no longer carries
  //    a `mode` at all (QA finding C-2 dropped the last-legacy field + column,
  //    migration 0024). When the chat refines a project, append a compact
  //    context block so the assistant knows what the project already carries.
  let systemInstruction = CHAT_SYSTEM_PROMPT;
  // 5a. "About me" (settings, profiles.about_me) as a block of its own, marked. It stands before the project context and says itself
  //     that conversation and project instructions take precedence (shared/lib/about-me.ts). A read error here doesn't stop the turn:
  //     Finn then answers without the details. The query runs next to that of the project (readAboutMe never throws), appended in this order.
  const aboutRead = readAboutMe(supabase, userId);
  let projectBlock: string | null = null;
  // Ownership-verified project id, never the raw input.projectId (QA finding
  // F-8). The request only checked the value was a UUID, not that this caller
  // owns it, and openTurn writes it straight into conversations.project_id
  // regardless — a chat could end up filed under a project its owner can't
  // see (the workspace route 404s them out) and not in the global chat list
  // either (that filters project_id IS NULL), invisibly orphaned. No data
  // leaked (buildProjectContext's own read is RLS-scoped and already
  // returned null for a foreign project), but a real integrity bug: deleting
  // that foreign project would cascade-delete a chat that isn't even yours.
  //
  // buildProjectContext already runs exactly this ownership read as part of
  // building the context block — its null return IS "not found or not
  // owned" (every other exit path returns a non-empty string, starting with
  // the project's own name) — so this reuses that result instead of a second
  // query, per query cost, per turn.
  let verifiedProjectId: string | null = null;
  if (input.projectId) {
    let ctx: string | null;
    try {
      ctx = await buildProjectContext(supabase, userId, input.projectId);
    } catch (err) {
      if (!(err instanceof DatabaseReadError)) throw err;
      await releaseReservations();
      captureError("chat.project_read_failed", err, { userId, projectId: input.projectId });
      return problem(503, m.chatUnavailable);
    }
    if (ctx) {
      projectBlock = ctx;
      verifiedProjectId = input.projectId;
    }
  }
  const about = await aboutRead;
  if (about) systemInstruction += `\n\n${about}`;
  if (projectBlock) systemInstruction += `\n\n${projectBlock}`;
  return { systemInstruction, verifiedProjectId };
}

/** Step 6: open the turn. If that fails, everything reserved goes back. */
export async function openChatTurn(args: {
  supabase: SupabaseClient;
  userId: string;
  input: ChatRequest;
  verifiedProjectId: string | null;
  uploads: ValidatedAttachment[];
  releaseReservations: Allowance["releaseReservations"];
  m: Messages["api"];
}): Promise<OpenedTurn | Response> {
  const { supabase, userId, input, verifiedProjectId, uploads, releaseReservations, m } = args;
  // 6. OPEN the turn before the model is asked. The whole turn used to be written only after the complete stream. Whoever closed the
  //    tab while Finn was answering thereby also lost their own question: it was never in the database, and the process that should
  //    have written it was exactly the one that the closing ended.
  //    Deliberately BEFORE the ReadableStream and not inside it: if writing fails, no status line has been sent yet, and the client
  //    gets an honest JSON error answer instead of a stream that ends at once with an error event.
  let opened: OpenedTurn;
  try {
    opened = await openTurn(supabase, userId, input, verifiedProjectId, uploads);
  } catch (err) {
    await releaseReservations();
    captureError("chat.open_turn_failed", err, { userId, projectId: verifiedProjectId });
    return problem(503, m.chatPersistFailed);
  }
  return opened;
}

/** Step 6b: what the model sees, the history with the attachments of its messages. */
export async function buildModelMessages(args: {
  supabase: SupabaseClient;
  userId: string;
  input: ChatRequest;
  uploads: ValidatedAttachment[];
  opened: OpenedTurn;
  override: Allowance["override"];
}): Promise<{
  inheritFrom: string | undefined;
  modelWindow: ChatMessage[];
  modelMessages: LlmMessage[];
  attachmentStats: { images: number; files: number };
}> {
  const { supabase, userId, input, uploads, opened, override } = args;
  // 6b. What the model sees: the history with the attachments of its messages. Before the stream and not inside it, because bytes
  //     can be fetched from the bucket in the process and an error here should still be an honest JSON answer, not an aborted
  //     stream. The stub answer needs none of this. `inheritAttachmentsFrom` counts only if the request also lists the same message
  //     as superseded (supersededMessageIds): so it is exactly the editing case and no freely selectable row.
  const inheritFrom =
    input.inheritAttachmentsFrom && input.supersededMessageIds?.includes(input.inheritAttachmentsFrom)
      ? input.inheritAttachmentsFrom
      : undefined;
  const modelWindow = trimHistory(input.messages);
  let modelMessages: LlmMessage[] = [];
  let attachmentStats = { images: 0, files: 0 };
  if (llmConfig() || override) {
    try {
      const history = await buildModelHistory({
        supabase,
        userId,
        conversationId: opened.conversationId,
        window: modelWindow,
        newMessageId: opened.userMessageId,
        inheritFrom,
        preloaded: new Map(uploads.map((u) => [u.id, u.bytes])),
      });
      modelMessages = collapseConsecutiveRoles(history.messages);
      attachmentStats = history.stats;
    } catch (err) {
      // Defensive: buildModelHistory already catches its own read errors. If something gets through anyway, Finn answers on the plain
      // text, instead of the turn failing after the question has been opened.
      captureError("chat.model_history_failed", err, { userId });
      modelMessages = collapseConsecutiveRoles(
        modelWindow.map((msg) => ({ role: msg.role, content: msg.content }))
      );
    }
  }
  return { inheritFrom, modelWindow, modelMessages, attachmentStats };
}

/** The person's "About me" block, or null (no details, or the profile wasn't readable). */
async function readAboutMe(supabase: SupabaseClient, userId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.from("profiles").select("about_me").eq("id", userId).maybeSingle();
    if (error) throw error;
    return aboutMeBlock(data?.about_me);
  } catch (err) {
    captureError("chat.about_me_read_failed", err, { userId });
    return null;
  }
}
