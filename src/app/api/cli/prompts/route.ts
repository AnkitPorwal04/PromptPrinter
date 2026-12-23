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
import {
  SAVED_PROMPT_COLUMNS,
  parseListLimit,
  parseQuery,
  toListItems,
} from "@/server/cli-login/saved-prompts";
import { likePattern, needsSieve } from "@/shared/lib/like-pattern";
import { captureError } from "@/shared/lib/observability";

const SIEVE_ROWS = 200;

export const runtime = "nodejs";

// The account's saved prompts for the terminal, newest first: the program's MCP server offers them to another AI
// (list_saved_prompts). Only read, only by bearer, as api/cli/me. Read through the user's RLS session and additionally expressly by `user_id`.
// `limit`: default 20, a number outside 1 to 50 is clamped, no number is 400 `invalid`.
// `q`: at most 200 characters (longer 400 `invalid`), searches case-insensitively in title and prompt text. One query of its own
// per column with `ilike`, the search text never stands in an `.or(...)` (shared/lib/like-pattern.ts).
const RATE_LIMIT = { limit: 120, windowMs: 10 * 60 * 1000 };

export async function GET(req: Request) {
  const m = requestT(req).t.api;

  const rl = await rateLimit(rateLimitKey(req, "cli-prompts"), RATE_LIMIT);
  if (!rl.allowed) return rateLimitedProblem(m.tooManyRequests, rl);

  const token = bearerToken(req);
  if (!token) return denied("cli-prompts", problem(401, CLI_PROBLEMS.unauthorized, { kind: "unauthorized" }));

  const params = new URL(req.url).searchParams;
  const limit = parseListLimit(params.get("limit"));
  const q = parseQuery(params.get("q"));
  if (limit === null || q === null) return problem(400, CLI_PROBLEMS.invalidQuery, { kind: "invalid" });

  try {
    const supabase = await createClientForRequest(req);
    const { data } = await supabase.auth.getUser();
    const user = data.user;
    if (!user) return denied("cli-prompts", problem(401, CLI_PROBLEMS.unauthorized, { kind: "unauthorized" }));
    if ((await checkCliSession(token)) !== "ok") return denied("cli-prompts", problem(401, CLI_PROBLEMS.unauthorized, { kind: "unauthorized" }));

    const query = () =>
      supabase
        .from("saved_prompts")
        .select(SAVED_PROMPT_COLUMNS)
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });

    // A star hits every character in the database, the sieve in toListItems discards rows afterwards. So that enough remains after the
    // sieve, the search then reads up to SIEVE_ROWS rows per column; hits beyond that are missing, but every request stays bounded.
    const rowsToRead = q && needsSieve(q) ? Math.max(limit, SIEVE_ROWS) : limit;
    const results = q
      ? await Promise.all([
          query().ilike("outputs->>title", likePattern(q)).limit(rowsToRead),
          query().ilike("outputs->>prompt", likePattern(q)).limit(rowsToRead),
        ])
      : [await query().limit(limit)];
    const rows = results.flatMap((result) => orThrow(result, "saved_prompts").data ?? []);

    return NextResponse.json(
      { prompts: toListItems(rows, limit, q) },
      { headers: { "cache-control": "no-store" } }
    );
  } catch (err) {
    captureError("cli.prompts_failed", err);
    return problem(503, CLI_PROBLEMS.unavailable, { kind: "unavailable" });
  }
}
