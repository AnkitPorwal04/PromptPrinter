import "server-only";

import { BrainAnalysisError } from "@/server/brain/analyze";
import { GithubImportError } from "@/server/brain/github";
import { problem } from "@/server/http/api-problem";
import type { createAdminClient } from "@/server/supabase/admin";
import type { Messages } from "@/shared/i18n/messages/de";
import { captureError } from "@/shared/lib/observability";

// The error path of the memory analysis (app/api/projects/[id]/brain/route.ts): error log, the status "failed" in the row
// and the response. Only a stable code goes into the response and the database, never the error's wording: a provider's or
// Postgres's names provider, model or tables.

/** Reports a failed analysis, sets its status to "failed" and answers 502 in the app language. */
export async function reportAnalysisFailure(
  err: unknown,
  ctx: {
    admin: ReturnType<typeof createAdminClient>;
    projectId: string;
    userId: string;
    byok: boolean;
    startedAt: number;
    m: Messages["api"];
  }
): Promise<Response> {
  const { admin, projectId, userId, byok, startedAt, m } = ctx;
  const code = errorCode(err);
  captureError("brain.analysis_failed", err, {
    userId,
    projectId,
    code,
    byok,
    latencyMs: Date.now() - startedAt,
  });

  const { error: failedWriteError } = await admin
    .from("project_brains")
    .update({ status: "failed", error_code: code, updated_at: new Date().toISOString() })
    .eq("project_id", projectId)
    .eq("user_id", userId);
  // Best effort: the response below reports the error either way; only the status stays on "analyzing", which the read page
  // resolves itself after a deadline (isAnalysisRunning).
  if (failedWriteError) captureError("brain.failed_status_write_failed", failedWriteError, { userId, projectId });

  return problem(502, describeBrainFailure(code, m), { code });
}

/** Stable code from the thrown error, never its wording. */
function errorCode(err: unknown): string {
  if (err instanceof GithubImportError) return err.code;
  if (err instanceof BrainAnalysisError) return err.code;
  return "analysis_failed";
}

/** The text for the code in the app language; a code without its own text gets the general one. */
function describeBrainFailure(code: string, m: Messages["api"]): string {
  const known: Record<string, string> = m.brainErrors;
  return known[code] ?? m.brainErrors.other;
}
