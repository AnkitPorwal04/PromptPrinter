import { NextResponse } from "next/server";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { denied } from "@/server/security/security-log";
import { bearerToken } from "@/server/supabase/bearer";
import { createClientForRequest } from "@/server/supabase/server";
import { orThrow } from "@/server/supabase/query";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { requestT } from "@/server/i18n";
import { CLI_PROBLEMS } from "@/server/cli-login/messages";
import { checkCliSession } from "@/server/cli-login/sessions";
import { SAVED_PROMPT_COLUMNS, toDetail } from "@/server/cli-login/saved-prompts";
import { captureError } from "@/shared/lib/observability";
import { isUuid } from "@/shared/lib/uuid";

export const runtime = "nodejs";

// A saved prompt in full, for the terminal (get_saved_prompt in the MCP server). Only read, only by bearer, through the RLS session
// and additionally expressly by `user_id`. A foreign row and one that doesn't exist get the same answer 404 `notFound`: the route
// doesn't reveal whether an ID exists elsewhere. No UUID is 400 `invalid`, without asking the database.
const RATE_LIMIT = { limit: 120, windowMs: 10 * 60 * 1000 };

type Params = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Params) {
  const m = requestT(req).t.api;

  const rl = await rateLimit(rateLimitKey(req, "cli-prompt"), RATE_LIMIT);
  if (!rl.allowed) return rateLimitedProblem(m.tooManyRequests, rl);

  const token = bearerToken(req);
  if (!token) return denied("cli-prompt", problem(401, CLI_PROBLEMS.unauthorized, { kind: "unauthorized" }));

  const { id } = await params;
  if (!isUuid(id)) return problem(400, CLI_PROBLEMS.invalidPromptId, { kind: "invalid" });

  try {
    const supabase = await createClientForRequest(req);
    const { data } = await supabase.auth.getUser();
    const user = data.user;
    if (!user) return denied("cli-prompt", problem(401, CLI_PROBLEMS.unauthorized, { kind: "unauthorized" }));
    if ((await checkCliSession(token)) !== "ok") return denied("cli-prompt", problem(401, CLI_PROBLEMS.unauthorized, { kind: "unauthorized" }));

    const result = await supabase
      .from("saved_prompts")
      .select(SAVED_PROMPT_COLUMNS)
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle();
    const row = orThrow(result, "saved_prompts").data;
    const prompt = row ? toDetail(row) : null;
    if (!prompt) return denied("cli-prompt", problem(404, CLI_PROBLEMS.promptNotFound, { kind: "notFound" }));

    return NextResponse.json(
      { id: prompt.id, title: prompt.title, content: prompt.content, createdAt: prompt.createdAt },
      { headers: { "cache-control": "no-store" } }
    );
  } catch (err) {
    captureError("cli.prompt_failed", err);
    return problem(503, CLI_PROBLEMS.unavailable, { kind: "unavailable" });
  }
}
