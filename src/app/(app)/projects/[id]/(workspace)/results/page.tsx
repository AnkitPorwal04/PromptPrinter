import Link from "next/link";
import { ArrowLeft, MessageSquare } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import { FadeIn } from "@/shared/motion/fade-in";
import { SavedPromptList } from "@/features/prompts/components/saved-prompt-list";
import { getProject } from "@/server/project";
import { createClient } from "@/server/supabase/server";
import { mapSavedPromptRows } from "@/shared/lib/saved-prompts";
import { SAVED_PROMPTS_LOAD_LIMIT, splitAtLimit } from "@/shared/lib/chat-limits";
import { getLocale, getT } from "@/server/i18n";
import { plural } from "@/shared/i18n/format";
import { orThrow } from "@/server/supabase/query";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: (await getT()).meta.results };
}

type Params = Promise<{ id: string }>;

// A saved prompt = a row in `saved_prompts` with outputs = { prompt, title } (see save-prompt-button.tsx).
// The results area of a project workspace (REDESIGN.md, phase 3): the prompts the user chose to keep out of their chats, newest
// first. Saving happens in the chat (chat-result-panel.tsx's "Save"); this page reads, copies, exports and deletes them.
export default async function ProjectResultsPage({ params }: { params: Params }) {
  const { id } = await params;
  // Resolves + ownership-scopes the project (404s otherwise), shared request
  // cache with the workspace layout so it costs no extra query. Also the
  // source of `userId` for the explicit defense-in-depth below (Security-Audit
  // finding L-3).
  const { userId } = await getProject(id);

  const supabase = await createClient();
  // Capped, because every row carries its full text (200 prompts are about 800 KB), and over-fetched by one (.range, not
  // .limit) so splitAtLimit below can tell "exactly at the cap" from "there are more"; the list loads the rest on request.
  // The count names the project's true total above a capped list.
  const [rowsRawResult, chatCountResult] = await Promise.all([
    supabase
      .from("saved_prompts")
      .select("id, created_at, outputs", { count: "exact" })
      .eq("project_id", id)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .order("id")
      .range(0, SAVED_PROMPTS_LOAD_LIMIT),
    supabase
      .from("conversations")
      .select("id", { count: "exact", head: true })
      .eq("project_id", id)
      .eq("user_id", userId),
  ]);
  const { data: rowsRaw, count } = orThrow(rowsRawResult, "saved_prompts");
  const { count: chatCount } = orThrow(chatCountResult, "conversations");

  const { items: rows, hasMore } = splitAtLimit(
    rowsRaw ?? [],
    SAVED_PROMPTS_LOAD_LIMIT
  );
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const prompts = mapSavedPromptRows(rows, t.prompts.fallbackTitle).map((p) => ({ ...p, projectId: id }));

  const backLink = (
    <Link
      href={`/projects/${id}`}
      className="mb-2 inline-flex items-center gap-1.5 text-[13px] text-secondary transition-colors hover:text-foreground"
    >
      <ArrowLeft className="h-3.5 w-3.5" />
      {t.pages.workspace.backToOverview}
    </Link>
  );

  if (prompts.length === 0 && !hasMore) {
    // Nothing saved yet. The chat is where prompts are created and saved, so
    // point there without claiming this page produces anything itself.
    const hasChats = (chatCount ?? 0) > 0;
    return (
      <FadeIn>
        {backLink}
        <div className="card-surface p-8 text-center">
          <AnimatedMascot state="waiting" size={72} priority className="mx-auto mb-3" />
          <p className="text-[14px] font-semibold text-foreground">
            {t.pages.results.noneTitle}
          </p>
          <p className="mx-auto mt-1 mb-5 max-w-sm text-[12.5px] leading-relaxed text-muted-foreground">
            {t.pages.results.noneBody}
          </p>
          <Button asChild size="sm">
            <Link href={hasChats ? `/projects/${id}` : `/projects/${id}/chats/new`}>
              <MessageSquare className="h-4 w-4" />
              {hasChats ? t.pages.results.toChats : t.pages.results.startFirst}
            </Link>
          </Button>
        </div>
      </FadeIn>
    );
  }

  return (
    <div>
      <FadeIn>
        <div className="mb-4">
          {backLink}
          <h2 className="text-[18px] font-semibold leading-[1.2] tracking-[-0.01em] text-foreground">
            {t.pages.results.title}
          </h2>
          <p className="mt-1 text-[12.5px] text-muted-foreground">
            {plural(t.pages.results.count, hasMore ? (count ?? prompts.length) : prompts.length, locale)}
          </p>
        </div>
      </FadeIn>

      <FadeIn>
        <SavedPromptList prompts={prompts} userId={userId} older={{ hasMore, rowsRead: rows.length, projectId: id }} />
      </FadeIn>
    </div>
  );
}
