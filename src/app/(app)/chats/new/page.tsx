import { redirect } from "next/navigation";
import { Chat } from "@/features/chat/components/chat";
import { FadeIn } from "@/shared/motion/fade-in";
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
  return { title: (await getT()).meta.newChat };
}

// The one way a chat starts (REDESIGN.md, phase 2), and the login landing. No mode choice, no visible page headline: Finn's empty
// state inside the chat IS the greeting. Screen readers still get a level-1 heading (#151, every other app page has one); the
// greeting inside the chat is the h2 below it. Once the first turn is persisted, the Chat component replaces the URL with the
// canonical /chats/[id]. `?from=<id>` puts one of the user's own saved prompts into the input field
// (server/start-from-prompt.ts), unsent.
export default async function NewChatPage({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  const t = await getT();
  const supabase = await createClient();
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const { from } = await searchParams;
  const [profile, savedPromptRowsResult, needsKey, freePromptsLeft, startPrompt, versionTarget] = await Promise.all([
    getSessionProfile(),
    // QA finding N-1: saving is project-independent now, a global chat's
    // dedup checks against every one of this user's saved prompts, not
    // a project-scoped subset. Explicit user_id on top of RLS, same
    // defense-in-depth as every other user-scoped query here.
    supabase
      .from("saved_prompts")
      .select("outputs")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(SAVED_PROMPTS_LOAD_LIMIT),
    getNeedsOwnKey(),
    getFreePromptsLeft(),
    loadStartPrompt(supabase, user.id, from),
    loadVersionTarget(supabase, user.id, { from }),
  ]);
  const { data: savedPromptRows } = orThrow(savedPromptRowsResult, "saved_prompts");
  const name = profile?.display_name || user.email?.split("@")[0] || null;
  const savedPrompts = extractSavedPromptContents(
    (savedPromptRows as { outputs: Record<string, unknown> | null }[] | null) ?? []
  );

  return (
    <div className="mx-auto max-w-[900px]">
      <h1 className="sr-only">{t.nav.newChat}</h1>
      <FadeIn>
        <Chat
          name={name}
          savedPrompts={savedPrompts}
          needsKey={needsKey}
          freePromptsLeft={freePromptsLeft}
          initialInput={startPrompt ? (startFromText(t.prompts.startFromPrefix, startPrompt) ?? undefined) : undefined}
          fromPromptId={startPrompt && versionTarget ? versionTarget.id : undefined}
          versionTarget={versionTarget}
        />
      </FadeIn>
    </div>
  );
}
