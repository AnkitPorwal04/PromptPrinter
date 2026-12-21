import { NextResponse } from "next/server";
import { problem } from "@/server/http/api-problem";
import { readBody } from "@/server/http/validated-body";
import { createClient } from "@/server/supabase/server";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { denied } from "@/server/security/security-log";
import { reserveModelCall } from "@/server/model-call";
import { chatCompleteStream, classifyLlmFailure, llmConfig, LlmEmptyReplyError } from "@/server/llm";
import { requestT } from "@/server/i18n";
import { describeLlmFailure } from "@/features/chat/lib/turn-failures";
import { isFilledFrom } from "@/shared/lib/placeholders";
import { deliveredPromptHash } from "@/server/free-trial";
import { captureError, logEvent } from "@/shared/lib/observability";
import {
  TEST_RUN_MAX_BODY_BYTES,
  TEST_RUN_MAX_OUTPUT_TOKENS,
  TEST_RUN_MAX_OUTPUT_TOKENS_BYOK,
  TEST_RUN_SYSTEM,
  testRunRequestSchema,
} from "@/shared/lib/test-run";
import { secondFactorRefusal } from "@/server/supabase/second-factor-refusal";
import type { Messages } from "@/shared/i18n/messages/de";

export const runtime = "nodejs";
// Like the chat: the stream's deadlines (server/llm/http.ts) reach beyond 120 s, and only when they apply does the catch branch
// below return the reservations. If Vercel aborted earlier, it would never run.
export const maxDuration = 300;

/** The browser's session with the second factor, otherwise the rejection. */
async function openSession(m: Messages["api"]) {
  let supabase: Awaited<ReturnType<typeof createClient>>;
  try {
    supabase = await createClient();
  } catch {
    return problem(503, m.chatUnavailable);
  }
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) return denied("test-run", problem(401, m.signInToChat));
  return (await secondFactorRefusal("test-run", supabase, user, m.secondFactorRequired)) ?? { supabase, user };
}

/**
 * Trial run: sends a finished prompt once unchanged to the person's model and returns the answer, so they see what an AI makes of
 * it. Without Finn's system prompt (only the neutral sentence TEST_RUN_SYSTEM, which Anthropic needs because an empty system text
 * is rejected), with limited output, not stored.
 * The same cost chain as the chat (server/model-call.ts): own key, otherwise server key as admin or in the free allowance, there
 * at most one trial run per prompt, which doesn't count as a free prompt but against the free daily budget. Only with a session in
 * the browser (cookie), no bearer.
 */
export async function POST(req: Request): Promise<Response> {
  // For the turn's overall deadline (server/llm/http.ts, turnDeadline).
  const requestStartedAt = Date.now();
  const m = requestT(req).t.api;
  const session = await openSession(m);
  if (session instanceof Response) return session;
  const { supabase, user } = session;

  const texts = { tooLarge: m.testRunTooLong, unreadable: m.unreadableReload };
  const read = await readBody(req, texts, TEST_RUN_MAX_BODY_BYTES);
  if (read instanceof Response) return read;
  const parsed = testRunRequestSchema.safeParse(read.body);
  if (!parsed.success) return problem(400, m.testRunTooLong);
  const { prompt, original } = parsed.data;
  // The text may deviate from the delivered prompt only in the placeholders; the hash applies to the delivered prompt, so a prompt
  // with differently filled placeholders gets no second free trial run.
  if (original !== undefined && !isFilledFrom(original, prompt)) return problem(400, m.unreadableReload);
  const promptHash = deliveredPromptHash(original ?? prompt);

  const allowance = await reserveModelCall({
    supabase,
    userId: user.id,
    appMetadata: user.app_metadata,
    m,
    checkHourlyLimit: () => rateLimit(rateLimitKey(req, "test-run", user.id), { limit: 30, windowMs: 60 * 60 * 1000 }),
    texts: {
      tooMany: m.tooManyRequests,
      budget: m.chatBudget,
      notConfigured: m.chatNotConfigured,
      unavailable: m.chatUnavailable,
    },
    // A trial run against the placeholder would be an invented answer that looks like a real one.
    stubOutsideProduction: false,
    freeTrial: {
      req,
      budget: m.freeTrialBudget,
      testRunOf: { promptHash, used: m.testRunUsed, accountUsed: m.testRunsUsed, notDelivered: m.testRunNotDelivered },
    },
  });
  if (allowance instanceof Response) return allowance;
  const { override, releaseReservations } = allowance;

  const startedAt = Date.now();
  let reply = "";
  try {
    for await (const chunk of chatCompleteStream({
      system: TEST_RUN_SYSTEM,
      messages: [{ role: "user", content: prompt }],
      maxOutputTokens: override ? TEST_RUN_MAX_OUTPUT_TOKENS_BYOK : TEST_RUN_MAX_OUTPUT_TOKENS,
      override: override ?? undefined,
      signal: req.signal,
      requestStartedAt,
    })) {
      reply += chunk;
    }
    if (!reply.trim()) throw new LlmEmptyReplyError(override?.provider ?? llmConfig()?.provider ?? "provider");
  } catch (err) {
    // If the browser aborts after text already came, the tokens are paid: the reservations stay, as with finishAborted in the chat
    // (api/chat/reply-stream.ts). Otherwise every trial run could be aborted shortly before the end and cost no place in the limits
    // per account, address and day.
    if (req.signal.aborted) {
      if (!reply.trim()) await releaseReservations();
      return new Response(null, { status: 499 });
    }
    await releaseReservations();
    captureError("test_run.failed", err, { userId: user.id, byok: Boolean(override) });
    return problem(502, describeLlmFailure(classifyLlmFailure(err), m));
  }

  logEvent("test_run", {
    userId: user.id,
    byok: Boolean(override),
    freeTrial: Boolean(allowance.freeTrial),
    promptChars: prompt.length,
    replyChars: reply.length,
    latencyMs: Date.now() - startedAt,
  });
  return NextResponse.json(
    { reply },
    // AI-generated (shared/lib/ai-marker.ts), like the chat's stream.
    { headers: { "cache-control": "no-store", "x-ai-generated": "true" } }
  );
}
