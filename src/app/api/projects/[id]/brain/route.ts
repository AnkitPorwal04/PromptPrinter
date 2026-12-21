import { NextResponse } from "next/server";
import { z } from "@/shared/lib/zod";
import { createClient } from "@/server/supabase/server";
import { createAdminClient } from "@/server/supabase/admin";
import { reserveModelCall, type ModelCallAllowance } from "@/server/model-call";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { problem } from "@/server/http/api-problem";
import { readBody } from "@/server/http/validated-body";
import { captureError, logEvent } from "@/shared/lib/observability";
import { denied } from "@/server/security/security-log";
import { analyzeProjectBrain } from "@/server/brain/analyze";
import { reportAnalysisFailure } from "@/server/brain/analysis-failure";
import { parseGithubRepoUrl } from "@/server/brain/github";
import { collectBrainSources } from "@/features/projects/lib/brain-sources";
import type { ProjectBrainFacts } from "@/shared/lib/project-brain";
import { projectKind } from "@/shared/lib/project-kind";
import { isUuid } from "@/shared/lib/uuid";
import { requestT } from "@/server/i18n";
import type { Messages } from "@/shared/i18n/messages/de";
import { LOCALE_ENGLISH_NAMES } from "@/shared/i18n/locales";
import { rememberRepoHead } from "@/server/brain/repo-status";
import { secondFactorRefusal } from "@/server/supabase/second-factor-refusal";

/** The model delivered, only saving failed: the costs have arisen. */
class BrainSaveError extends Error {}

export const runtime = "nodejs";
// Like /api/chat: an analysis reads up to 14 repo files plus the project files and then makes a model call. Normally that is a few
// seconds (measured live: about 4.5 s for the model part), but a large repo plus screenshots can lie markedly above, and a timeout
// in the middle leaves an "analyzing" status that only the timeout fallback in project-brain.ts resolves again.
export const maxDuration = 300;

// The analysis of the project memory.
// ─── Why the analysis runs synchronously in the route ──────────────────────
// The app has no job system (no cron on Vercel, no queue), and introducing one only for this would be a bigger intervention than
// the feature itself. The analysis is a single model call and typically takes seconds, a wait that a UI with a spinner can
// depict honestly. The price: if the request breaks off, the status stays on "analyzing", because the process that would have to
// clean it up is exactly the one that's gone. Instead of building a cron for that, the read side decides by elapsed time
// (isAnalysisRunning), and "Analyse again" is always allowed.
// ─── Why the writes run through the service-role client ────────────────────
// project_brains deliberately has only a select grant (migration 0037): the table's only value is that the facts come from real
// sources, and an insert/update grant for `authenticated` would mean that anyone could write their "analysed" result from the
// browser console. The price is that RLS no longer applies here: so the route checks ownership itself before it writes anything,
// and every write additionally filters on user_id.

const brainRequestSchema = z.object({
  // null = remove a stored repo again; omitted = keep the one already stored.
  repoUrl: z.string().trim().max(300).nullish(),
});

type Params = { params: Promise<{ id: string }> };

// An analysis is a model call like a chat turn and runs through the same chain (server/model-call.ts): with its own key on the
// user's account, without it only for admins on the server key. It offers no free allowance: that counts finished prompts, and an
// analysis is none.
// On input the call is more expensive than a chat turn (up to 60,000 characters of sources), on output markedly cheaper (about 250
// tokens instead of up to 6144). Measured live a text analysis comes to about $0.0005, the same order of magnitude as a chat
// turn, so it counts like one against the server key's daily budget.

export async function POST(req: Request, { params }: Params) {
  // The language of the error messages: that of the app (cookie pp-locale).
  const m = requestT(req).t.api;
  const { id: projectId } = await params;
  // A mistyped identifier is a 404 like a foreign project, before sign-in and database: Postgres would reject it with an error, and
  // that counts below as a read error (503 and a log entry per call).
  if (!isUuid(projectId)) return denied("brain", problem(404, m.projectNotFound));

  const request = await authorizeBrainRequest(req, m, projectId);
  if (request instanceof Response) return request;
  const { supabase, user, userId, project, requestedRepoUrl } = request;

  const admin = createAdminClient();
  const repoUrl = await resolveRepoUrl(admin, projectId, userId, requestedRepoUrl, m);
  if (repoUrl instanceof Response) return repoUrl;

  // 4. BYOK, access to the server key, limits: the same chain as /api/chat (server/model-call.ts), because behind it stands the same
  //    cost driver, a model call on the server key. An own, tight hourly limit instead of the chat's 120: an analysis reads a whole
  //    repo and is thus the most expensive single action of the app. Five per hour cover every real work pattern (one analyses a
  //    project once and afterwards when sources change) and cap the GitHub requests along. No stub mode: an invented fact list is
  //    worse than none, because it then travels into EVERY prompt of this project, so also in development a clear refusal instead of
  //    a placeholder answer.
  const allowance = await reserveModelCall({
    supabase,
    userId,
    appMetadata: user.app_metadata,
    m,
    checkHourlyLimit: () => rateLimit(rateLimitKey(req, "brain", userId), { limit: 5, windowMs: 60 * 60 * 1000 }),
    texts: {
      tooMany: m.brainTooMany,
      budget: m.brainBudget,
      notConfigured: m.brainNotConfigured,
      unavailable: m.brainUnavailable,
    },
    stubOutsideProduction: false,
  });
  if (allowance instanceof Response) return allowance;
  const { override, releaseReservations } = allowance;

  // 5. Set the status to "running" so a reload shows the spinner instead of a seemingly unchanged empty state.
  const startedAt = Date.now();
  const { error: startError } = await admin.from("project_brains").upsert(
    {
      project_id: projectId,
      user_id: userId,
      status: "analyzing",
      repo_url: repoUrl,
      error_code: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "project_id" }
  );
  // If creating the row fails, the paid analysis would run into nothing: the final update would find no row in which to store the
  // result. So don't even start.
  if (startError) {
    await releaseReservations();
    captureError("brain.start_failed", startError, { userId, projectId });
    return problem(503, m.brainUnavailable);
  }

  try {
    return await analyzeAndSave({ req, supabase, admin, userId, projectId, project, repoUrl, override, startedAt, m });
  } catch (err) {
    // The call delivered nothing usable, so it cost nothing that should be charged to anyone, the same logic as in the chat. Exception:
    // the model delivered and only saving failed.
    if (!(err instanceof BrainSaveError)) await releaseReservations();
    return reportAnalysisFailure(err, { admin, projectId, userId, byok: Boolean(override), startedAt, m });
  }
}

/** Deletes a project's memory again. */
export async function DELETE(req: Request, { params }: Params) {
  // The language of the error messages: that of the app (cookie pp-locale).
  const m = requestT(req).t.api;
  const { id: projectId } = await params;
  // As in POST: an identifier that is no UUID is a 404 before Postgres rejects it.
  if (!isUuid(projectId)) return denied("brain", problem(404, m.projectNotFound));

  let supabase: Awaited<ReturnType<typeof createClient>>;
  try {
    supabase = await createClient();
  } catch {
    return problem(503, m.unavailableShort);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return denied("brain", problem(401, m.signInRequired));
  const unproven = await secondFactorRefusal("brain", supabase, user, m.secondFactorRequired);
  if (unproven) return unproven;

  // Here too ownership first through the RLS-bound client, because the deletion below hangs on the service-role client.
  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (projectError) {
    captureError("brain.project_read_failed", projectError, { userId: user.id, projectId });
    return problem(503, m.brainUnavailable);
  }
  if (!project) return denied("brain", problem(404, m.projectNotFound), { userId: user.id, projectId });

  const admin = createAdminClient();
  const { error } = await admin
    .from("project_brains")
    .delete()
    .eq("project_id", projectId)
    .eq("user_id", user.id);

  if (error) {
    captureError("brain.delete_failed", error, { userId: user.id, projectId });
    return problem(500, m.deleteFailed);
  }

  return NextResponse.json({ status: "idle" as const });
}

async function authorizeBrainRequest(req: Request, m: Messages["api"], projectId: string) {
  // 1. Session before the body: without sign-in the route reads and parses no body only to then say 401.
  let supabase: Awaited<ReturnType<typeof createClient>>;
  try {
    supabase = await createClient();
  } catch {
    return problem(503, m.brainUnavailable);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return denied("brain", problem(401, m.signInRequired));
  const unproven = await secondFactorRefusal("brain", supabase, user, m.secondFactorRequired);
  if (unproven) return unproven;
  const userId = user.id;

  const read = await readBody(req, m);
  if (read instanceof Response) return read;

  const parsed = brainRequestSchema.safeParse(read.body ?? {});
  if (!parsed.success) return problem(400, m.unprocessable);

  // 2. Ownership. Explicit user_id next to RLS, here not only defense in depth: the writes below run through the service-role
  //    client, for which RLS doesn't apply at all, so this is the only place that still establishes "belongs to you".
  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("name, type")
    .eq("id", projectId)
    .eq("user_id", userId)
    .maybeSingle();
  // A read error is not "not found": 503, not 404.
  if (projectError) {
    captureError("brain.project_read_failed", projectError, { userId, projectId });
    return problem(503, m.brainUnavailable);
  }
  // Foreign and nonexistent get the same answer, otherwise the route reveals which project IDs exist.
  if (!project) return denied("brain", problem(404, m.projectNotFound), { userId, projectId });
  return { supabase, user, userId, project, requestedRepoUrl: parsed.data.repoUrl };
}

async function resolveRepoUrl(
  admin: ReturnType<typeof createAdminClient>,
  projectId: string,
  userId: string,
  requested: string | null | undefined,
  m: Messages["api"]
): Promise<string | null | Response> {
  // 3. Resolve repo URL: the one sent along wins, otherwise the stored one.
  const { data: existing, error: existingError } = await admin
    .from("project_brains")
    .select("repo_url")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .maybeSingle();
  // Without the stored address the upsert below would silently delete a stored repo.
  if (existingError) {
    captureError("brain.brain_read_failed", existingError, { userId, projectId });
    return problem(503, m.brainUnavailable);
  }

  let repoUrl: string | null = existing?.repo_url ?? null;
  if (requested !== undefined) {
    const raw = requested;
    if (raw === null || raw === "") {
      repoUrl = null;
    } else {
      const ref = parseGithubRepoUrl(raw);
      if (!ref) {
        return problem(400, m.repoInvalid, {
          code: "repo_invalid_url",
        });
      }
      repoUrl = ref.url;
    }
  }
  return repoUrl;
}

async function analyzeAndSave(ctx: {
  req: Request;
  supabase: Awaited<ReturnType<typeof createClient>>;
  admin: ReturnType<typeof createAdminClient>;
  userId: string;
  projectId: string;
  project: { name: string; type: string };
  repoUrl: string | null;
  override: ModelCallAllowance["override"];
  startedAt: number;
  m: Messages["api"];
}): Promise<Response> {
  const { req, supabase, admin, userId, projectId, project, repoUrl, override, startedAt, m } = ctx;
  const collected = await collectBrainSources(supabase, userId, projectId, {
    projectName: project.name,
    repoUrl,
    signal: req.signal,
  });

  const { facts, model } = await analyzeProjectBrain(collected.input, {
    override: override ?? undefined,
    signal: req.signal,
    // The memory appears in the rail, so in the app's language.
    language: LOCALE_ENGLISH_NAMES[requestT(req).locale],
    // A CV needs different questions than a repository (#154).
    kind: projectKind(project.type),
  });

  const analyzedAt = new Date().toISOString();
  const { data: saved, error: saveError } = await admin
    .from("project_brains")
    .update({
      status: "ready",
      facts,
      sources: collected.sources,
      source_digest: collected.digest,
      repo_url: collected.repoUrl,
      repo_ref: collected.repoRef,
      model,
      error_code: null,
      analyzed_at: analyzedAt,
      updated_at: analyzedAt,
    })
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .select("project_id");
  // Not stored doesn't mean finished, but the model has worked: the reservations stay (like the chat on persist_failed), the catch
  // below reports the error and sets the status.
  if (saveError) throw new BrainSaveError("project_brains update failed", { cause: saveError });
  // No row hit: the memory or the whole project was deleted during the analysis, which may run up to maxDuration. No "ready" for a
  // result that is missing after the reload, but the same answer as for a project that doesn't exist. The reservations stay here
  // too, the model has worked.
  if (!saved?.length) {
    logEvent("brain.analysis_discarded", {
      userId,
      projectId,
      byok: Boolean(override),
      model,
      latencyMs: Date.now() - startedAt,
    });
    return denied("brain", problem(404, m.projectNotFound), { userId, projectId });
  }
  await rememberRepoHead(collected.repoUrl, collected.repoRef);

  logEvent("brain.analyzed", {
    userId,
    projectId,
    byok: Boolean(override),
    model,
    sources: collected.sources.length,
    images: collected.input.images.length,
    hasRepo: Boolean(collected.input.repo),
    confidence: facts.confidence,
    latencyMs: Date.now() - startedAt,
  });

  return NextResponse.json({
    status: "ready" as const,
    facts: facts satisfies ProjectBrainFacts,
    sources: collected.sources,
    sourceDigest: collected.digest,
    repoUrl: collected.repoUrl,
    model,
    analyzedAt,
  });
}
