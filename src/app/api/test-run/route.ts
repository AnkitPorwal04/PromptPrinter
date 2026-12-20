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
// Wie der Chat: die Fristen des Stroms (server/llm/http.ts) reichen über 120 s hinaus, und erst wenn sie greifen, gibt der
// catch-Zweig unten die Reservierungen zurück. Bräche Vercel vorher ab, liefe er nie.
export const maxDuration = 300;

/** Die Sitzung des Browsers samt zweitem Faktor, sonst die Absage. */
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
 * Probelauf: schickt einen fertigen Prompt einmal unverändert an das Modell der Person und gibt die Antwort zurück,
 * damit sie sieht, was eine KI daraus macht. Ohne Finns Systemprompt (nur der neutrale Satz TEST_RUN_SYSTEM, den
 * Anthropic braucht, weil ein leerer Systemtext abgelehnt wird), mit begrenzter Ausgabe, nicht gespeichert.
 *
 * Dieselbe Kostenkette wie der Chat (server/model-call.ts): eigener Key, sonst Server-Key als Admin oder im
 * Gratis-Rahmen, dort höchstens ein Probelauf je Prompt, der nicht als Gratis-Prompt zählt, aber gegen das
 * Gratis-Tagesbudget. Nur mit Sitzung im Browser (Cookie), kein Bearer.
 */
export async function POST(req: Request): Promise<Response> {
  // Für die Gesamtfrist des Zugs (server/llm/http.ts, turnDeadline).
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
  // Der Text darf vom gelieferten Prompt nur in den Platzhaltern abweichen; der Hash gilt dem gelieferten Prompt,
  // damit ein Prompt mit anders gefüllten Platzhaltern keinen zweiten Gratis-Probelauf bekommt.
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
    // Ein Probelauf gegen den Platzhalter wäre eine erfundene Antwort, die wie eine echte aussieht.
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
    // Bricht der Browser ab, nachdem schon Text kam, sind die Token bezahlt: die Reservierungen bleiben stehen, wie bei
    // finishAborted im Chat (api/chat/reply-stream.ts). Sonst liesse sich jeder Probelauf kurz vor dem Ende abbrechen
    // und kostete keinen Platz in den Grenzen je Konto, Adresse und Tag.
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
    // KI-erzeugt (shared/lib/ai-marker.ts), wie der Strom des Chats.
    { headers: { "cache-control": "no-store", "x-ai-generated": "true" } }
  );
}
