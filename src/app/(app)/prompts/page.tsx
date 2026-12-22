import Link from "next/link";
import { redirect } from "next/navigation";
import { MessageSquare } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import { FadeIn } from "@/shared/motion/fade-in";
import { SavedPromptList } from "@/features/prompts/components/saved-prompt-list";
import { createClient } from "@/server/supabase/server";
import { getSessionUser } from "@/server/session";
import { mapSavedPromptRows } from "@/shared/lib/saved-prompts";
import { SAVED_PROMPTS_LOAD_LIMIT, splitAtLimit } from "@/shared/lib/chat-limits";
import { getLocale, getT } from "@/server/i18n";
import { fmt, plural } from "@/shared/i18n/format";
import { orThrow } from "@/server/supabase/query";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: (await getT()).meta.savedPrompts };
}

// The project-independent saved-prompt library (QA finding N-1, built per
// explicit product direction rather than the audit's own two proposed
// fixes): every prompt this user has ever saved, from any chat — global or
// project — in one place, newest first, findable by name later. A project's
// own /projects/[id]/results stays as the project-scoped view of the same
// underlying rows (saved_prompts); this is the unscoped one. Naming happens
// here or on that page (saved-prompt-list.tsx's inline rename), never at
// save time in the chat itself, saving stays a single zero-friction click.
export default async function SavedPromptsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const supabase = await createClient();

  // Explicit user_id on top of RLS (defense in depth, same as every other
  // user-scoped query here), not project-scoped at all — that's the point.
  // M-17: over-fetched by one (.range, not .limit) so
  // splitAtLimit below can tell "exactly at the cap" from "there are more" —
  // this used to silently drop anything past SAVED_PROMPTS_LOAD_LIMIT and
  // show the truncated count as if it were the true total.
  const rowsRawResult = await supabase
    .from("saved_prompts")
    .select("id, created_at, outputs, project_id")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .range(0, SAVED_PROMPTS_LOAD_LIMIT);
  const { data: rowsRaw } = orThrow(rowsRawResult, "saved_prompts");

  const { items: rows, hasMore } = splitAtLimit(
    rowsRaw ?? [],
    SAVED_PROMPTS_LOAD_LIMIT
  );
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  // The project per prompt: "Use as starting point" opens the new chat where the prompt was saved.
  const projectOf = new Map(rows.map((row) => [row.id, row.project_id]));
  const prompts = mapSavedPromptRows(rows, t.prompts.fallbackTitle).map((p) => ({
    ...p,
    projectId: projectOf.get(p.id) ?? null,
  }));

  if (prompts.length === 0) {
    return (
      <div className="mx-auto max-w-[900px]">
        <FadeIn>
          <div className="mb-8">
            <h1 className="text-[32px] md:text-[40px] leading-[1.05] tracking-[-0.03em] font-semibold text-foreground">
              {t.pages.savedPrompts.title}
            </h1>
            <p className="mt-1.5 text-[14px] text-secondary">{t.pages.savedPrompts.subtitle}</p>
          </div>
          <div className="card-surface p-8 text-center">
            <AnimatedMascot state="waiting" size={72} priority className="mx-auto mb-3" />
            <p className="text-[14px] font-semibold text-foreground">
              {t.pages.results.noneTitle}
            </p>
            <p className="mx-auto mt-1 mb-5 max-w-sm text-[12.5px] leading-relaxed text-muted-foreground">
              {t.pages.savedPrompts.noneBody}
            </p>
            <Button asChild size="sm">
              <Link href="/chats/new">
                <MessageSquare className="h-4 w-4" />
                {t.pages.results.startFirst}
              </Link>
            </Button>
          </div>
        </FadeIn>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[900px]">
      <FadeIn>
        <div className="mb-8">
          <h1 className="text-[32px] md:text-[40px] leading-[1.05] tracking-[-0.03em] font-semibold text-foreground">
            {t.pages.savedPrompts.title}
          </h1>
          {/* Labelled as the "newest N" when the cap applies, instead of claiming a total that doesn't exist like that. */}
          <p className="mt-1.5 text-[14px] text-secondary">
            {hasMore
              ? fmt(t.pages.results.newest, { count: SAVED_PROMPTS_LOAD_LIMIT })
              : plural(t.pages.results.count, prompts.length, locale)}
          </p>
        </div>
      </FadeIn>

      <FadeIn delay={0.06}>
        <SavedPromptList prompts={prompts} userId={user.id} heading="h2" />
      </FadeIn>
    </div>
  );
}
