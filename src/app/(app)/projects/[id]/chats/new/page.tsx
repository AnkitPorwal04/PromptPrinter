import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Chat } from "@/features/chat/components/chat";
import { FadeIn } from "@/shared/motion/fade-in";
import { getProject } from "@/server/project";
import { createClient } from "@/server/supabase/server";
import { getFreePromptsLeft, getNeedsOwnKey, getSessionProfile, getSessionUser } from "@/server/session";
import { extractSavedPromptContents } from "@/shared/lib/saved-prompts";
import { SAVED_PROMPTS_LOAD_LIMIT } from "@/shared/lib/chat-limits";
import { getT } from "@/server/i18n";
import { orThrow } from "@/server/supabase/query";
import { loadStartPrompt } from "@/server/start-from-prompt";
import { loadVersionTarget } from "@/server/prompt-version-target";
import { startFromText } from "@/shared/lib/start-from-prompt";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: (await getT()).meta.newProjectChat };
}

type Params = Promise<{ id: string }>;

// A fresh chat inside the workspace: inherits briefing + structure as context (buildProjectContext in the chat API), gets its
// canonical subroute /projects/[id]/chats/[cid] after the first turn. `?from=<id>` puts one of the user's own saved prompts into
// the input field (server/start-from-prompt.ts), unsent.
export default async function NewProjectChatPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { id } = await params;
  const { from } = await searchParams;
  const project = await getProject(id);

  // Whether saved results exist decides the empty-state copy: refining
  // something vs. starting the project's first work.
  const supabase = await createClient();
  const user = await getSessionUser();
  const [savedPromptRowsResult, profile, needsKey, freePromptsLeft, startPrompt, versionTarget] = await Promise.all([
    // `outputs` instead of only a count: the save button thus gets the saved prompts' texts and is disabled for them from the start.
    // The texts stand in the delivered page, so only the newest SAVED_PROMPTS_LOAD_LIMIT. Whether the project has results is told by
    // `count`, which counts all rows. user_id in addition to RLS.
    supabase
      .from("saved_prompts")
      .select("outputs", { count: "exact" })
      .eq("project_id", id)
      .eq("user_id", project.userId)
      .order("created_at", { ascending: false })
      .limit(SAVED_PROMPTS_LOAD_LIMIT),
    getSessionProfile(),
    getNeedsOwnKey(),
    getFreePromptsLeft(),
    loadStartPrompt(supabase, project.userId, from),
    loadVersionTarget(supabase, project.userId, { from }),
  ]);
  const { data: savedPromptRows, count } = orThrow(savedPromptRowsResult, "saved_prompts");
  const t = await getT();
  const name = profile?.display_name || user?.email?.split("@")[0] || null;
  const savedPrompts = extractSavedPromptContents(
    (savedPromptRows as { outputs: Record<string, unknown> | null }[] | null) ?? []
  );

  // A chat room, not a workspace panel (Chat-vs-Workspace-Trennung): no rail,
  // no project meta here, same narrow reading column the standalone chats
  // use, so a project chat feels like any other chat, just aware of its
  // project in the background. Only the back-link ties it to the workspace.
  return (
    <div className="mx-auto max-w-[900px]">
      {/* The visible greeting is an h2 of the empty chat, as on /chats/new. */}
      <h1 className="sr-only">{t.nav.newChat}</h1>
      <FadeIn>
        <Link
          href={`/projects/${id}`}
          className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-secondary transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {t.pages.workspace.backToOverview}
        </Link>
      </FadeIn>
      <Chat
        projectId={project.id}
        hasResults={(count ?? 0) > 0}
        savedPrompts={savedPrompts}
        name={name}
        needsKey={needsKey}
        freePromptsLeft={freePromptsLeft}
        initialInput={startPrompt ? (startFromText(t.prompts.startFromPrefix, startPrompt) ?? undefined) : undefined}
        fromPromptId={startPrompt && versionTarget ? versionTarget.id : undefined}
        versionTarget={versionTarget}
      />
    </div>
  );
}
