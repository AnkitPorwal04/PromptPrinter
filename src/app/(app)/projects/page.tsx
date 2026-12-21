import Link from "next/link";
import { redirect } from "next/navigation";
import { FadeIn } from "@/shared/motion/fade-in";
import { AppHeader } from "@/shell/components/app-header";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import { LibraryBrowser, type LibraryItem } from "@/features/prompts/components/library-browser";
import { NewProjectButton } from "@/features/projects/components/new-project";
import { createClient } from "@/server/supabase/server";
import { getSessionUser } from "@/server/session";
import { LIST_LOAD_LIMIT, splitAtLimit } from "@/shared/lib/chat-limits";
import { getT } from "@/server/i18n";
import { fmt } from "@/shared/i18n/format";
import { orThrow } from "@/server/supabase/query";

export async function generateMetadata() {
  return { title: (await getT()).meta.projects };
}

export const dynamic = "force-dynamic";

type ProjectQueryRow = {
  id: string;
  name: string;
  updated_at: string;
  is_favorite: boolean;
};

// One row per project from project_summaries() (supabase/migrations/0016, 0023, last 0049). Chat and prompt counters come from
// this one indexed query instead of from all rows of `saved_prompts`, which would otherwise be counted in the browser.
type ProjectSummaryRow = {
  project_id: string;
  chat_count: number;
  saved_count: number;
};

// Projekte is the one home for every workspace, this page used to be a plain
// grid; it now also carries what Bibliothek used to do (search, filter by
// favorites/recency, saved-prompt + chat counts) since the two were always the
// same underlying rows viewed two ways. See DESIGN.md-adjacent IA notes.
export default async function ProjectsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const supabase = await createClient();

  const t = await getT();
  const [rawProjectsResult, rawSummariesResult] = await Promise.all([
    // Capped + over-fetched by one (see LIST_LOAD_LIMIT): this was unbounded.
    // project_summaries stays uncapped on purpose — it returns one small
    // counts row per project and is joined by id below, so rows past the cap
    // are simply never looked up.
    supabase
      .from("projects")
      .select("id, name, updated_at, is_favorite")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .range(0, LIST_LOAD_LIMIT),
    supabase.rpc("project_summaries"),
  ]);
  const { data: rawProjects } = orThrow(rawProjectsResult, "projects");
  const { data: rawSummaries } = orThrow(rawSummariesResult, "project_summaries");

  const { items: projects, hasMore } = splitAtLimit(
    (rawProjects as ProjectQueryRow[] | null) ?? []
  );
  const summaryByProject = new Map<string, ProjectSummaryRow>();
  for (const s of (rawSummaries as ProjectSummaryRow[] | null) ?? []) {
    summaryByProject.set(s.project_id, s);
  }

  const items: LibraryItem[] = projects.map((p) => ({
    id: p.id,
    name: p.name,
    updatedAt: p.updated_at,
    savedPromptCount: summaryByProject.get(p.id)?.saved_count ?? 0,
    chatCount: summaryByProject.get(p.id)?.chat_count ?? 0,
    isFavorite: p.is_favorite,
  }));

  return (
    <div>
      {/* Only the empty state gets a subtitle, once projects exist, the
          grid itself is self-explanatory and doesn't need re-narrating on
          every visit. */}
      <AppHeader
        mascot="delivering"
        title={t.pages.projects.title}
        subtitle={items.length === 0 ? t.pages.projects.emptySubtitle : undefined}
        action={items.length > 0 ? <NewProjectButton /> : undefined}
      />

      {items.length === 0 ? (
        <FadeIn>
          <div className="dash-continue relative overflow-hidden rounded-2xl border border-border p-8 md:p-10 text-center shadow-card">
            <AnimatedMascot state="building" size={92} priority className="mx-auto mb-4" />
            <p className="text-[15px] font-semibold text-foreground">
              {t.pages.projects.emptyTitle}
            </p>
            {/* A chat creates no project. An existing chat can afterwards be moved into an existing project with move-to-project.tsx. */}
            <p className="mx-auto mt-1.5 mb-6 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
              {t.pages.projects.emptyBody}
            </p>
            <div className="flex flex-col items-center gap-2.5 sm:flex-row sm:justify-center">
              <NewProjectButton />
              <Link
                href="/chats/new"
                className="text-[13px] text-muted-foreground transition-colors hover:text-foreground"
              >
                {t.pages.projects.orChat}
              </Link>
            </div>
          </div>
        </FadeIn>
      ) : (
        <FadeIn>
          <LibraryBrowser items={items} userId={user.id} />
          {/* LibraryBrowser's search filters what's loaded, so a truncated
              list would make its "nothing found" quietly wrong. Say it. */}
          {hasMore && (
            <p className="mt-4 text-center text-[12.5px] text-tertiary">
              {fmt(t.pages.projects.truncated, { count: LIST_LOAD_LIMIT })}
            </p>
          )}
        </FadeIn>
      )}
    </div>
  );
}
