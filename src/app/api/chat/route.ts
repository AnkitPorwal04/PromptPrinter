import { requestT } from "@/server/i18n";
import { authenticate, checkAttachments, readTranscript } from "./gate";
import { reserveAllowance } from "./allowance";
import { buildModelMessages, buildSystemInstruction, openChatTurn } from "./turn";
import { replyStream } from "./reply-stream";

export const runtime = "nodejs";
export const maxDuration = 300;

// POST /api/chat: one chat turn. The route is only the order of the steps, the steps stand next to it:
//   gate.ts          1 session, 2 read and check history, 2b check attachments
//   allowance.ts     3 access to the server key, 4 hourly limit, 4b daily budget, 4c production lock
//   turn.ts          5 system prompt, 6 open turn, 6b history for the model
//   reply-stream.ts  7 produce reply, store it, deliver as an SSE stream
// A step returns EITHER a response (the route answers with it at once) OR its value. The order is contract, and every exit after
// the first reservation returns it: route.exits.test.ts pins both.
export async function POST(req: Request) {
  // For the turn's overall deadline: what the steps before the model take counts against maxDuration.
  const requestStartedAt = Date.now();
  // The language of the error messages: that of the app (cookie pp-locale).
  const { t, locale } = requestT(req);
  const m = t.api;

  const session = await authenticate(req, m);
  if (session instanceof Response) return session;
  const { supabase, userId, appMetadata } = session;

  const input = await readTranscript(req, m, locale);
  if (input instanceof Response) return input;

  const uploads = await checkAttachments({ supabase, userId, input, m, locale });
  if (uploads instanceof Response) return uploads;

  const allowance = await reserveAllowance({ req, supabase, userId, appMetadata, m });
  if (allowance instanceof Response) return allowance;
  const { override, freeTrial, releaseReservations } = allowance;

  const system = await buildSystemInstruction({ supabase, userId, input, releaseReservations, m });
  if (system instanceof Response) return system;
  const { systemInstruction, verifiedProjectId } = system;

  const opened = await openChatTurn({
    supabase,
    userId,
    input,
    verifiedProjectId,
    uploads,
    releaseReservations,
    m,
  });
  if (opened instanceof Response) return opened;

  const { inheritFrom, modelWindow, modelMessages, attachmentStats } = await buildModelMessages({
    supabase,
    userId,
    input,
    uploads,
    opened,
    override,
  });

  const stream = replyStream({
    req,
    requestStartedAt,
    supabase,
    userId,
    m,
    input,
    uploads,
    opened,
    override,
    freeTrial,
    releaseReservations,
    systemInstruction,
    verifiedProjectId,
    inheritFrom,
    modelWindow,
    modelMessages,
    attachmentStats,
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      // Disabling proxy buffering (nginx et al.) so deltas actually arrive
      // incrementally instead of being held until the stream closes.
      "x-accel-buffering": "no",
      // Machine-readable: the content of this stream is AI-generated (EU AI Act Art. 50(2), shared/lib/ai-marker.ts). A first layer, no watermark.
      "x-ai-generated": "true",
    },
  });
}
