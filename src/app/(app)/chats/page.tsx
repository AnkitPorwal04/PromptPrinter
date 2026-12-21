import Link from "next/link";
import { redirect } from "next/navigation";
import { MessageSquare } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { FadeIn } from "@/shared/motion/fade-in";
import { AppHeader } from "@/shell/components/app-header";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import { ChatList, type ChatListItem } from "@/features/chat/components/chat-list";
import { createClient } from "@/server/supabase/server";
import { getSessionUser } from "@/server/session";
import { LIST_LOAD_LIMIT, splitAtLimit } from "@/shared/lib/chat-limits";
import { getT } from "@/server/i18n";
import { fmt } from "@/shared/i18n/format";
import { orThrow } from "@/server/supabase/query";

export async function generateMetadata() {
  return { title: (await getT()).meta.chats };
}

export const dynamic = "force-dynamic";

type ConversationQueryRow = {
  id: string;
  title: string;
  updated_at: string;
  messages: { count: number }[] | null;
};

// The home of the global chats (REDESIGN.md, Phase 2): a calm list, newest
// first. Chats that belong to a project live in their workspace and are
// deliberately not shown here; the sidebar carries resume, so this page needs
// no featured hero, just the work.
export default async function ChatsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const supabase = await createClient();
  const t = await getT();

  // Capped, and over-fetched by one so the note below can be truthful about
  // whether anything was cut. This read was unbounded: every global chat the
  // account ever had, each one also carrying a `messages(count)` aggregate, so
  // the cost scaled with total messages written rather than with what the page
  // shows. Explicit user_id on top of RLS, this project's standard for
  // user-scoped reads.
  const { data: raw } = orThrow(
    await supabase
    .from("conversations")
    .select("id, title, updated_at, messages(count)")
    .eq("user_id", user.id)
    .is("project_id", null)
    .order("updated_at", { ascending: false })
    .range(0, LIST_LOAD_LIMIT),
    "conversations"
  );

  const { items: rows, hasMore } = splitAtLimit(
    (raw as ConversationQueryRow[] | null) ?? []
  );
  const chats: ChatListItem[] = rows.map((c) => ({
    id: c.id,
    title: c.title,
    updatedAt: c.updated_at,
    messageCount: c.messages?.[0]?.count ?? 0,
  }));

  const hasChats = chats.length > 0;

  const newChatAction = (
    <Button asChild>
      <Link href="/chats/new">
        <MessageSquare className="h-4 w-4" />
        {t.nav.newChat}
      </Link>
    </Button>
  );

  return (
    <div>
      {/* Only the empty state gets a subtitle, once chats exist, the list
          itself is self-explanatory and doesn't need re-narrating on every visit. */}
      <AppHeader
        mascot="listening"
        title={t.pages.chats.title}
        subtitle={hasChats ? undefined : t.pages.chats.emptySubtitle}
        action={hasChats ? newChatAction : undefined}
      />

      {!hasChats ? (
        <FadeIn>
          <div className="dash-continue relative overflow-hidden rounded-2xl border border-border p-8 md:p-10 text-center shadow-card">
            <AnimatedMascot state="curious" size={92} priority className="mx-auto mb-4" />
            <p className="text-[15px] font-semibold text-foreground">{t.pages.chats.emptyTitle}</p>
            {/* No handoff here: a chat can't create a project. What does exist is the "Save" button in the result panel                 (chat-result-panel.tsx), which puts a prompt into the library under /prompts. */}
            <p className="mx-auto mt-1.5 mb-6 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
              {t.pages.chats.emptyBody}
            </p>
            <Button asChild>
              <Link href="/chats/new">
                <MessageSquare className="h-4 w-4" />
                {t.pages.chats.startFirst}
              </Link>
            </Button>
          </div>
        </FadeIn>
      ) : (
        <FadeIn>
          <ChatList chats={chats} userId={user.id} />
          {/* Say it rather than silently showing a truncated list. There is no
              "load more" here yet — a real follow-up, same open point the
              saved-prompt cap carries. */}
          {hasMore && (
            <p className="mt-4 text-center text-[12.5px] text-tertiary">
              {fmt(t.pages.chats.truncated, { count: LIST_LOAD_LIMIT })}
            </p>
          )}
        </FadeIn>
      )}
    </div>
  );
}
