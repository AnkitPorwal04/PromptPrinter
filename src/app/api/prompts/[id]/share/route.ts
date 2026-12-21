import { NextResponse } from "next/server";
import { z } from "@/shared/lib/zod";
import { createClient } from "@/server/supabase/server";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { denied } from "@/server/security/security-log";
import { recordSecurityEvent } from "@/server/security/security-events";
import { createShare, revokeShare, shareTokenFor } from "@/server/prompt-share";
import { requestT } from "@/server/i18n";
import { captureError } from "@/shared/lib/observability";
import type { Messages } from "@/shared/i18n/messages/de";
import { secondFactorRefusal } from "@/server/supabase/second-factor-refusal";

type ShareMessages = Messages["share"];

export const runtime = "nodejs";

// Sharing a saved prompt by link (migration 0057, server/prompt-share.ts).
//   GET     is it shared? { token | null }
//   POST    share, returns { token } (the same if it is already shared)
//   DELETE  revoke
// The session comes from the cookie, the prompt's identifier from the address; whether the prompt belongs to the account is
// checked by the route with the person's client (RLS) and additionally with user_id before the service role writes. In the log
// the identifier is called `savedId`: a key with the word "prompt" would be blacked out (shared/lib/observability.ts).

const idSchema = z.string().uuid();

// A bucket of its own per method: the lookup when expanding every prompt may use up neither sharing nor revoking. Revoking gets
// its own so a link can always be taken back.
const WINDOW_MS = 60 * 60 * 1000;
type Limit = (req: Request, userId: string) => ReturnType<typeof rateLimit>;
const LIMITS: Record<"GET" | "POST" | "DELETE", Limit> = {
  GET: (req, userId) => rateLimit(rateLimitKey(req, "prompt-share-read", userId), { limit: 300, windowMs: WINDOW_MS }),
  POST: (req, userId) => rateLimit(rateLimitKey(req, "prompt-share", userId), { limit: 60, windowMs: WINDOW_MS }),
  DELETE: (req, userId) => rateLimit(rateLimitKey(req, "prompt-share-revoke", userId), { limit: 60, windowMs: WINDOW_MS }),
};

/** The sign-in messages that don't stand under share. */
const pickApi = ({ signInRequired, tooManyRequests, secondFactorRequired }: Messages["api"]) => ({
  signInRequired,
  tooManyRequests,
  secondFactorRequired,
});

type Context = { params: Promise<{ id: string }> };

async function authorize(
  req: Request,
  ctx: Context,
  method: keyof typeof LIMITS,
  m: ShareMessages & { signInRequired: string; tooManyRequests: string; secondFactorRequired: string }
): Promise<{ userId: string; promptId: string } | Response> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return denied("prompt-share", problem(401, m.signInRequired));
  const unproven = await secondFactorRefusal("prompt-share", supabase, user, m.secondFactorRequired);
  if (unproven) return unproven;

  const parsed = idSchema.safeParse((await ctx.params).id);
  if (!parsed.success) return denied("prompt-share", problem(404, m.notFound), { userId: user.id });
  const promptId = parsed.data;

  const rl = await LIMITS[method](req, user.id);
  if (!rl.allowed) return rateLimitedProblem(m.tooManyRequests, rl);

  const { data, error } = await supabase
    .from("saved_prompts")
    .select("id")
    .eq("id", promptId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) {
    captureError("prompt_share.owner_read_failed", error, { userId: user.id });
    return problem(503, m.failed);
  }
  if (!data) return denied("prompt-share", problem(404, m.notFound), { userId: user.id });
  return { userId: user.id, promptId };
}

export async function GET(req: Request, ctx: Context) {
  const { t } = requestT(req);
  const m = { ...t.share, ...pickApi(t.api) };
  const auth = await authorize(req, ctx, "GET", m);
  if (auth instanceof Response) return auth;
  try {
    return NextResponse.json({ token: await shareTokenFor(auth.userId, auth.promptId) });
  } catch (err) {
    captureError("prompt_share.read_failed", err, { userId: auth.userId });
    return problem(503, m.failed);
  }
}

export async function POST(req: Request, ctx: Context) {
  const { t } = requestT(req);
  const m = { ...t.share, ...pickApi(t.api) };
  const auth = await authorize(req, ctx, "POST", m);
  if (auth instanceof Response) return auth;
  let share: { token: string; created: boolean };
  try {
    share = await createShare(auth.userId, auth.promptId);
  } catch (err) {
    captureError("prompt_share.create_failed", err, { userId: auth.userId });
    return problem(503, m.failed);
  }
  if (share.created) await recordSecurityEvent("prompt.shared", auth.userId, { savedId: auth.promptId });
  return NextResponse.json({ token: share.token });
}

export async function DELETE(req: Request, ctx: Context) {
  const { t } = requestT(req);
  const m = { ...t.share, ...pickApi(t.api) };
  const auth = await authorize(req, ctx, "DELETE", m);
  if (auth instanceof Response) return auth;
  let revoked: boolean;
  try {
    revoked = await revokeShare(auth.userId, auth.promptId);
  } catch (err) {
    captureError("prompt_share.revoke_failed", err, { userId: auth.userId });
    return problem(503, m.failed);
  }
  if (revoked) await recordSecurityEvent("prompt.unshared", auth.userId, { savedId: auth.promptId });
  return NextResponse.json({ token: null });
}
