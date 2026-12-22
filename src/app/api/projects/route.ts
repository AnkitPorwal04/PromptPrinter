import { NextResponse } from "next/server";
import { z } from "@/shared/lib/zod";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { createClient } from "@/server/supabase/server";
import { resolvePlan } from "@/shared/lib/plans";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { readValidatedBody } from "@/server/http/validated-body";
import { captureError } from "@/shared/lib/observability";
import { denied } from "@/server/security/security-log";
import { requestT } from "@/server/i18n";
import { fmt } from "@/shared/i18n/format";
import type { Messages } from "@/shared/i18n/messages/de";
import { secondFactorRefusal } from "@/server/supabase/second-factor-refusal";
import { storableText } from "@/shared/lib/storable-text";

export const runtime = "nodejs";

// Direct workspace creation (REDESIGN.md, phase 3): a project comes into being at the start of the work, a name suffices,
// everything else grows in the workspace. Server-side, so the project limit (plans.ts, plus the database trigger
// enforce_project_cap) is enforced here, not only in the client.

const createProjectSchema = z.object({
  name: z.string().overwrite(storableText).trim().min(2, "Name muss mindestens 2 Zeichen haben").max(80),
});

export async function POST(req: Request) {
  // The language of the error messages: that of the app (cookie pp-locale).
  const m = requestT(req).t.api;
  // Session first, body second: parsing before
  // authenticating let an unauthenticated caller make the server read and parse
  // an unbounded payload just to be told 401. readValidatedBody caps the read too.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return denied("projects", problem(401, m.signInRequired));
  const unproven = await secondFactorRefusal("projects", supabase, user, m.secondFactorRequired);
  if (unproven) return unproven;

  const input = await readValidatedBody(req, createProjectSchema, m);
  if (input instanceof Response) return input;

  const refused = await enforceProjectLimits(req, supabase, user.id, m);
  if (refused) return refused;

  // An empty workspace: only name + owner. `type` starts as general; the "Software project" tick in the workspace switches it to software.
  const { data: project, error } = await supabase
    .from("projects")
    .insert({ user_id: user.id, name: input.data.name, type: "general" })
    .select("id")
    .single();

  if (error || !project?.id) {
    // Generic to the client, detailed to the logs (Security-Audit finding
    // M-1): a PostgREST/Postgres message names constraints, columns and
    // policies, which is schema disclosure for anyone who can POST here.
    captureError("projects.create_failed", error ?? new Error("insert returned no id"), {
      userId: user.id,
    });
    return problem(500, m.projectCreateFailed);
  }

  return NextResponse.json({ projectId: project.id as string });
}

/** Project limit and hourly limit: the rejection as an answer, otherwise null. */
async function enforceProjectLimits(
  req: Request,
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  m: Messages["api"]
): Promise<Response | null> {
  // The project limit applies to every account except admins. The count expressly filters on the owner although RLS already narrows
  // it (second line, the count enforces a limit). It runs before the hourly limit so is_admin can exempt the account from that too.
  const [profileResult, countResult] = await Promise.all([
    supabase.from("profiles").select("plan, is_admin").eq("id", userId).maybeSingle(),
    supabase
      .from("projects")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId),
  ]);
  // A read error is no answer: a count of 0 would mean "under the limit", a null profile would take an admin's exception away.
  if (profileResult.error || countResult.error) {
    captureError("projects.limit_read_failed", profileResult.error ?? countResult.error, { userId });
    return problem(503, m.projectCreateFailed);
  }
  const { plan, isAdmin, limits } = resolvePlan(profileResult.data);
  const projectCount = countResult.count;
  if ((projectCount ?? 0) >= limits.projects) {
    return denied(
      "projects",
      problem(
        403,
        fmt(m.projectLimit, { plan, limit: limits.projects }),
        { kind: "projects", limit: limits.projects, current: projectCount ?? 0, plan }
      ),
      { userId, reason: "project_limit" }
    );
  }

  if (!isAdmin) {
    const rl = await rateLimit(rateLimitKey(req, "projects", userId), {
      limit: 30,
      windowMs: 60 * 60 * 1000,
    });
    if (!rl.allowed) return rateLimitedProblem(m.tooManyRequests, rl);
  }
  return null;
}
