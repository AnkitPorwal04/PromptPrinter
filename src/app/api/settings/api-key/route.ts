import { NextResponse } from "next/server";
import { z } from "@/shared/lib/zod";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { EndpointAddressError } from "@/server/security/url-safety";
import { createClient } from "@/server/supabase/server";
import { lacksSecondFactor } from "@/server/supabase/assurance";
import { chatComplete, type LlmOverride } from "@/server/llm";
import {
  activateByokProvider,
  byokRow,
  removeByokRow,
  saveByokRow,
  type ByokRow,
  type ByokTarget,
} from "@/server/byok";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { validationProblem } from "@/server/http/validation-problem";
import { readBody } from "@/server/http/validated-body";
import { captureError } from "@/shared/lib/observability";
import { recordSecurityEvent } from "@/server/security/security-events";
import { denied } from "@/server/security/security-log";
import { detectProviderFromKey } from "@/shared/lib/byok-detect";
import { requestT } from "@/server/i18n";
import { fmt } from "@/shared/i18n/format";
import type { Messages } from "@/shared/i18n/messages/de";

export const runtime = "nodejs";

// Settings → "Own API keys" (BYOK): save, switch and remove the own key from Anthropic, OpenAI or Gemini, plus any
// OpenAI-compatible endpoint ('custom', such as Z.ai, DeepSeek, Groq or OpenRouter). The chats then run on the own account
// instead of the server key (LlmOverride, server/llm/types.ts). Before encrypting and saving a test call goes to the provider: a
// typo or a revoked key fails here with a clear message, not silently on the next chat turn.

const NAMED_PROVIDERS = ["anthropic", "openai", "gemini"] as const;
const PROVIDERS = [...NAMED_PROVIDERS, "custom"] as const;

// The interface has only one field, no provider menu. The primary branch therefore deliberately carries NO `provider`: which of
// the three named providers is meant the server derives below from the key itself (detectProviderFromKey), never from a statement
// of the browser. `.strict()` isn't a style choice here: without it Zod would silently discard a `provider: "custom"` sent along
// (with label, baseUrl and model) and let the request pass in THIS branch before the custom branch is checked. Every faulty
// custom input would then run unnoticed into the wrong path.
const primarySaveSchema = z
  .object({ apiKey: z.string().trim().min(1, "Key darf nicht leer sein").max(300) })
  .strict();
const customSaveSchema = z.object({
  provider: z.literal("custom"),
  apiKey: z.string().trim().min(1, "Key darf nicht leer sein").max(300),
  label: z.string().trim().min(1, "Name darf nicht leer sein").max(60),
  baseUrl: z.string().trim().url("Muss eine gültige URL sein").max(300),
  model: z.string().trim().min(1, "Modell darf nicht leer sein").max(100),
});
const saveSchema = z.union([primarySaveSchema, customSaveSchema]);

// Read with the session, written only through server/byok.ts with the service-role key (migration 0060).
const activateSchema = z.object({ provider: z.enum(PROVIDERS) });

const HOUR_MS = 60 * 60 * 1000;

// An hourly limit of its own per method (each scope as a literal, tests/guards/rate-limit-scopes.test.ts) and the sentence for
// when the profile can't be read for it. Saving is tighter: it calls the provider to check the key.
const KEY_LIMITS = {
  POST: {
    check: (req: Request, userId: string) =>
      rateLimit(rateLimitKey(req, "api-key-save", userId), { limit: 30, windowMs: HOUR_MS }),
    failed: "keySaveFailed",
  },
  PATCH: {
    check: (req: Request, userId: string) =>
      rateLimit(rateLimitKey(req, "api-key-update", userId), { limit: 60, windowMs: HOUR_MS }),
    failed: "keyActivateFailed",
  },
  DELETE: {
    check: (req: Request, userId: string) =>
      rateLimit(rateLimitKey(req, "api-key-delete", userId), { limit: 60, windowMs: HOUR_MS }),
    failed: "keyRemoveFailed",
  },
} as const;

export async function POST(req: Request) {
  // The language of the error messages: that of the app (cookie pp-locale).
  const m = requestT(req).t.api;
  // First the caller, then the body: it carries the key in plain text, and without sign-in the route doesn't read it.
  const owner = await requireKeyOwner(m);
  if (owner instanceof Response) return owner;
  const { supabase, user } = owner;

  const request = await readSaveRequest(req, m);
  if (request instanceof Response) return request;
  const { apiKey, resolved } = request;
  const provider = resolved.provider;

  const limited = await enforceKeyLimit(req, owner, "POST", m);
  if (limited) return limited;

  const override: LlmOverride =
    resolved.provider === "custom"
      ? { provider: resolved.provider, apiKey, baseUrl: resolved.baseUrl, model: resolved.model }
      : { provider: resolved.provider, apiKey };

  const unverified = await verifyKey(override, m);
  if (unverified) return unverified;

  let row: ByokRow;
  try {
    row = byokRow(user.id, apiKey, resolved);
  } catch (err) {
    // Without API_KEY_ENCRYPTION_SECRET: in production startup prevents that (env.ts), locally the value is often missing.
    captureError("api_key.encrypt_failed", err, { userId: user.id, provider });
    return problem(500, m.keySaveFailed);
  }

  // New or replaced: the log should be able to tell the two apart. A read error doesn't stop the saving.
  const { data: before, error: beforeError } = await supabase
    .from("user_api_keys")
    .select("provider")
    .eq("user_id", user.id)
    .eq("provider", provider)
    .maybeSingle();

  const { error } = await saveByokRow(row);
  if (error) {
    // General to the browser, detailed into the log. Unlike with the test call above, here the own database speaks: its message names
    // columns and constraints, the user can do nothing with that, an attacker can.
    captureError("api_key.save_failed", error, { userId: user.id, provider });
    return problem(500, m.keySaveFailed);
  }
  await recordSecurityEvent("api_key.saved", user.id, { provider, replaced: beforeError ? null : Boolean(before) });

  // The first key must become the active one, otherwise it would lie stored and unused. Later ones don't take the place: switching
  // is the user's decision (PATCH below), so a second provider never silently changes whose key pays.
  const { data: active, error: activeError } = await supabase
    .from("user_api_keys")
    .select("provider")
    .eq("user_id", user.id)
    .eq("is_active", true)
    .maybeSingle();
  // A read error is not "no active key yet": otherwise this key would take another's place. The save above is an upsert, a second
  // attempt is harmless. The key is already saved, though: the message therefore says that activating is still open, not that saving failed.
  if (activeError) {
    captureError("api_key.active_read_failed", activeError, { userId: user.id, provider });
    return problem(503, m.keyActivateFailed);
  }
  if (!active) {
    const { error: activateError } = await activateByokProvider(user.id, provider);
    if (activateError) {
      captureError("api_key.activate_failed", activateError, { userId: user.id, provider });
    } else {
      await recordSecurityEvent("api_key.activated", user.id, { provider, automatic: true });
    }
  }

  return NextResponse.json({ ok: true });
}

/**
 * Determines which stored key runs this account's chats.
 * Through the function set_active_byok_provider_for instead of two updates: deleting the old tick and setting the new one must be
 * one statement. Otherwise after a half failure no active key would remain (silently back to the server provider and its limits)
 * or two, which the partial index rejects.
 */
export async function PATCH(req: Request) {
  // The language of the error messages: that of the app (cookie pp-locale).
  const m = requestT(req).t.api;
  const owner = await requireKeyOwner(m);
  if (owner instanceof Response) return owner;
  const { supabase, user } = owner;

  const limited = await enforceKeyLimit(req, owner, "PATCH", m);
  if (limited) return limited;

  const read = await readBody(req, m);
  if (read instanceof Response) return read;
  const parsed = activateSchema.safeParse(read.body);
  if (!parsed.success) return problem(400, m.keyUnknownProviderShort);
  const { provider } = parsed.data;

  // Only a stored provider is activated. Otherwise the function would set every row to is_active = false (nothing matches) and the
  // account would silently fall back to the server key.
  const { data: existing, error: existingError } = await supabase
    .from("user_api_keys")
    .select("provider")
    .eq("user_id", user.id)
    .eq("provider", provider)
    .maybeSingle();
  if (existingError) {
    captureError("api_key.existing_read_failed", existingError, { userId: user.id, provider });
    return problem(503, m.keyActivateFailed);
  }
  if (!existing) return denied("api_key", problem(404, m.keyNotFound), { userId: user.id, provider });

  const { error } = await activateByokProvider(user.id, provider);
  if (error) {
    captureError("api_key.activate_failed", error, { userId: user.id, provider });
    return problem(500, m.keyActivateFailed);
  }
  await recordSecurityEvent("api_key.activated", user.id, { provider, automatic: false });

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  // The language of the error messages: that of the app (cookie pp-locale).
  const m = requestT(req).t.api;
  const provider = new URL(req.url).searchParams.get("provider");
  if (!provider || !PROVIDERS.includes(provider as (typeof PROVIDERS)[number])) {
    return problem(400, m.keyUnknownProviderShort);
  }

  const owner = await requireKeyOwner(m);
  if (owner instanceof Response) return owner;
  const { user } = owner;

  const limited = await enforceKeyLimit(req, owner, "DELETE", m);
  if (limited) return limited;

  const { error, removed } = await removeByokRow(user.id, provider);
  if (error) {
    captureError("api_key.delete_failed", error, { userId: user.id, provider });
    return problem(500, m.keyRemoveFailed);
  }
  if (removed) await recordSecurityEvent("api_key.removed", user.id, { provider });

  return NextResponse.json({ ok: true });
}

async function readSaveRequest(req: Request, m: Messages["api"]): Promise<{ apiKey: string; resolved: ByokTarget } | Response> {
  const read = await readBody(req, m);
  if (read instanceof Response) return read;
  const { body } = read;

  const parsed = saveSchema.safeParse(body);
  if (!parsed.success) {
    // `issues` reports the union's first soft branch, so for a custom body the primary one ("unknown keys"). We tell the user what is
    // wrong in THEIR branch.
    const isCustom = typeof body === "object" && body !== null && "provider" in body && body.provider === "custom";
    const own = (isCustom ? customSaveSchema : primarySaveSchema).safeParse(body);
    return validationProblem(m, parsed.error.issues, own.success ? undefined : own.error.issues);
  }

  // The provider either comes along (custom branch: own endpoint details can't be guessed) or follows from the key's format.
  // `resolved` holds provider and, only for custom, label, baseUrl and model together as ONE distinguishable object: so
  // `resolved.provider === "custom"` narrows further up without `!` and without a second variable.
  const apiKey = parsed.data.apiKey;
  const resolved: ByokTarget | null = "provider" in parsed.data
    ? {
        provider: parsed.data.provider,
        label: parsed.data.label,
        baseUrl: parsed.data.baseUrl,
        model: parsed.data.model,
      }
    : (() => {
        const detected = detectProviderFromKey(apiKey);
        return detected ? { provider: detected } : null;
      })();
  if (!resolved) {
    return problem(
      400,
      m.keyUnknownProvider,
      { kind: "unknownProvider" }
    );
  }
  return { apiKey, resolved };
}

/**
 * Who may save, switch and remove keys: signed in and, with a second factor set up, with its proof (AAL2). Every method of this
 * route starts with this (tests/guards/second-factor.test.ts).
 */
async function requireKeyOwner(m: Messages["api"]) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return denied("api_key", problem(401, m.signInRequired));
  if (await lacksSecondFactor(supabase, user)) {
    return denied("api_key", problem(403, m.secondFactorRequired, { code: "aal2_required" }), { userId: user.id });
  }
  return { supabase, user };
}

type KeyOwner = Exclude<Awaited<ReturnType<typeof requireKeyOwner>>, Response>;

/** The method's hourly limit, admins exempt: the rejection as an answer, otherwise null. */
async function enforceKeyLimit(
  req: Request,
  { supabase, user }: KeyOwner,
  method: keyof typeof KEY_LIMITS,
  m: Messages["api"]
): Promise<Response | null> {
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("is_admin")
    .eq("id", user.id)
    .maybeSingle();
  // A read error is not "no admin": the route doesn't guess.
  if (profileError) {
    captureError("api_key.profile_read_failed", profileError, { userId: user.id });
    return problem(503, m[KEY_LIMITS[method].failed]);
  }
  if (profile?.is_admin) return null;
  const rl = await KEY_LIMITS[method].check(req, user.id);
  return rl.allowed ? null : rateLimitedProblem(m.tooManyRequests, rl);
}

/** An address our own check refuses is said in the user's language, everything else is the provider's own text. */
function verifyFailureReason(err: unknown, m: Messages["api"]): string {
  if (err instanceof EndpointAddressError) return m.endpointAddress[err.problem];
  return err instanceof Error ? err.message : m.keyVerifyUnknown;
}

async function verifyKey(override: LlmOverride, m: Messages["api"]): Promise<Response | null> {
  // The key is checked at the real provider before it is ever stored. The one deliberate exception to the rule of never showing the
  // browser a provider's error text (the chat classifies it, classifyLlmFailure): here only the key's owner reads it, in the middle
  // of setting up, and "invalid_api_key" or "model not found" is exactly the information with which they get on. No other way uses this.
  try {
    await chatComplete({
      system: "Antworte ausschliesslich mit dem einen Wort OK.",
      messages: [{ role: "user", content: "Test." }],
      maxOutputTokens: 10,
      override,
    });
  } catch (err) {
    return problem(
      400,
      fmt(m.keyVerifyFailed, { reason: verifyFailureReason(err, m) })
    );
  }
  return null;
}
