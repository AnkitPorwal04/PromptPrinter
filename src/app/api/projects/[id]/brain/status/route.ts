import { NextResponse } from "next/server";
import { createClient } from "@/server/supabase/server";
import { problem } from "@/server/http/api-problem";
import { denied } from "@/server/security/security-log";
import { captureError } from "@/shared/lib/observability";
import { isRepoStale } from "@/server/brain/repo-status";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { requestT } from "@/server/i18n";
import { isUuid } from "@/shared/lib/uuid";
import { secondFactorRefusal } from "@/server/supabase/second-factor-refusal";

export const runtime = "nodejs";

// Has the analysed GitHub repo changed since the analysis? (#244)
// A read route: it changes nothing, uses no model and counts against no quota. It reads the own row in project_brains (RLS and
// explicit user_id) and compares the stored tree SHA with the state at GitHub, see server/brain/repo-status.ts. `stale: null`
// means "unknown" and leads to no hint in the interface: no repo, no comparison possible, GitHub unreachable.
// The workspace layout never calls this route: the memory card asks itself when it appears.

type Params = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Params) {
  const m = requestT(req).t.api;
  const { id: projectId } = await params;
  if (!isUuid(projectId)) return denied("brain-status", problem(404, m.projectNotFound));

  let supabase: Awaited<ReturnType<typeof createClient>>;
  try {
    supabase = await createClient();
  } catch {
    return problem(503, m.brainUnavailable);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return denied("brain-status", problem(401, m.signInRequired));
  const unproven = await secondFactorRefusal("brain-status", supabase, user, m.secondFactorRequired);
  if (unproven) return unproven;

  // The card asks at most once per opening; more is no human. Above the limit "unknown", so no hint and no request to GitHub: if the
  // hint is missing, nothing breaks.
  const rl = await rateLimit(rateLimitKey(req, "brain-status", user.id), { limit: 120, windowMs: 60 * 60 * 1000 });
  if (!rl.allowed) return NextResponse.json({ stale: null }, { headers: { "cache-control": "no-store" } });

  // Foreign and nonexistent look alike: both `null`, the route reveals no project IDs.
  const { data: row, error } = await supabase
    .from("project_brains")
    .select("status, repo_url, repo_ref")
    .eq("project_id", projectId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) {
    captureError("brain.status_read_failed", error, { userId: user.id, projectId });
    return problem(503, m.brainUnavailable);
  }

  const stale =
    row && row.status === "ready" ? await isRepoStale(row.repo_url, row.repo_ref, req.signal) : null;

  // Never from the browser cache: after "Analyse again" the next answer must be right.
  return NextResponse.json({ stale }, { headers: { "cache-control": "no-store" } });
}
