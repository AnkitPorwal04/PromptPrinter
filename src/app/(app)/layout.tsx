import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { Sidebar, type SidebarChat, type SidebarProject } from "@/shell/components/sidebar";
import { MobileNav } from "@/shell/components/mobile-nav";
import { ToastProvider } from "@/shared/ui/toast";
import { ThemeProvider } from "@/shared/providers/theme-provider";
import { createClient } from "@/server/supabase/server";
import { getSessionProfile, getSessionUser } from "@/server/session";
import { I18nProvider } from "@/shared/i18n/provider";
import { DEFAULT_LOCALE, LOCALE_COOKIE, toLocale } from "@/shared/i18n/locales";
import { defaultLocaleFor, localeFromSettings, messagesFor } from "@/server/i18n";
import { captureError } from "@/shared/lib/observability";

type SidebarChatRow = { id: string; title: string };
type SidebarProjectRow = { id: string; name: string; is_favorite: boolean | null };

// Auth-gated shell. The proxy already guards these routes; fetching the
// user here is both the defense-in-depth check and the source for the
// sidebar's account menu.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Cached per request: the same answer also serves getProject() and the pages below, instead of each asking itself.
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const supabase = await createClient();

  // The CSP nonce for next-themes' inline script, which prevents a flash of the wrong theme. It is read here, not in the root
  // layout: there it would make every page dynamic, also the legal texts. This layout is dynamic anyway through the session check
  // above, so here it costs nothing.
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  // The sidebar's collapse state and user-chosen width both live in cookies
  // so the server renders the correct size on first paint, no client-side
  // snap after hydration for either.
  const cookieStore = await cookies();
  const sidebarCollapsed = cookieStore.get("pp-sidebar")?.value === "1";
  const sidebarWidthCookie = Number(cookieStore.get("pp-sidebar-width")?.value);
  const sidebarWidth =
    Number.isFinite(sidebarWidthCookie) && sidebarWidthCookie > 0 ? sidebarWidthCookie : 264;

  // The sidebar: the newest chats without a project (project chats stand in their workspace) and the projects, favourites first.
  // Both lists are narrowed by RLS and additionally user_id from the verified session: if a policy went too far, the sidebar would
  // otherwise show foreign titles. The profile comes from getSessionProfile(), whose row the pages below reuse in the same request,
  // and is read in parallel with the two lists.
  const [profile, rawChatsResult, rawProjectsResult] = await Promise.all([
    getSessionProfile(),
    supabase
      .from("conversations")
      .select("id, title")
      .eq("user_id", user.id)
      .is("project_id", null)
      .order("updated_at", { ascending: false })
      .limit(5),
    supabase
      .from("projects")
      .select("id, name, is_favorite")
      .eq("user_id", user.id)
      .order("is_favorite", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(5),
  ]);
  // The two lists are shortcuts: if reading them fails, the sidebar stays empty and the page below opens, instead of the whole app
  // falling into global-error. The pages themselves read their data with orThrow.
  if (rawChatsResult.error) captureError("sidebar.chats_read_failed", rawChatsResult.error);
  if (rawProjectsResult.error) captureError("sidebar.projects_read_failed", rawProjectsResult.error);
  const rawChats = rawChatsResult.error ? null : rawChatsResult.data;
  const rawProjects = rawProjectsResult.error ? null : rawProjectsResult.data;

  // Language: cookie first, otherwise the choice stored in the profile (new device), otherwise the default for the account (English,
  // German for accounts from before the switch, defaultLocaleFor). The profile came above anyway, so the decision costs no further
  // query. If it deviates from the default, the provider writes the cookie back so the API routes (which read only the cookie)
  // answer in this language from now on.
  const cookieLocale = toLocale(cookieStore.get(LOCALE_COOKIE)?.value);
  const locale = cookieLocale ?? localeFromSettings(profile?.settings) ?? defaultLocaleFor(user.created_at);
  const t = messagesFor(locale);

  const sidebarChats: SidebarChat[] = ((rawChats as SidebarChatRow[] | null) ?? []).map(
    (c) => ({ id: c.id, title: c.title })
  );
  const sidebarProjects: SidebarProject[] = (
    (rawProjects as SidebarProjectRow[] | null) ?? []
  ).map((p) => ({ id: p.id, name: p.name, isFavorite: p.is_favorite ?? false }));

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem
      disableTransitionOnChange
      nonce={nonce}
    >
      <I18nProvider
        locale={locale}
        messages={t}
        persistCookie={!cookieLocale && locale !== DEFAULT_LOCALE}
      >
        <ToastProvider>
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-200 focus:rounded-lg focus:border focus:border-ring/50 focus:bg-surface-raised focus:px-4 focus:py-2 focus:text-[13px] focus:text-foreground"
          >
            {t.shell.skipToContent}
          </a>
          <div className="min-h-screen md:flex">
            <Sidebar
              initialCollapsed={sidebarCollapsed}
              initialWidth={sidebarWidth}
              chats={sidebarChats}
              projects={sidebarProjects}
              email={user.email ?? ""}
              isAdmin={profile?.is_admin ?? false}
              displayName={profile?.display_name ?? null}
            />
            <div className="min-w-0 flex-1 px-6 md:px-10 pb-16">
              {/* Mobile-only nav trigger, the desktop sidebar is hidden below md
                  so this is the sole way to move between sections on a phone.
                  Sticky so it stays reachable while a long chat thread scrolls. */}
              <div className="sticky top-0 z-30 -mx-6 bg-background/70 px-6 pb-2 pt-3 backdrop-blur-xl md:hidden">
                <MobileNav chats={sidebarChats} projects={sidebarProjects} />
              </div>
              <main
                id="main-content"
                tabIndex={-1}
                className="mx-auto w-full max-w-container pt-6 md:pt-8 focus:outline-hidden"
              >
                {children}
              </main>
            </div>
          </div>
        </ToastProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
