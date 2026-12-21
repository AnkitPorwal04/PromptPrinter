import { redirect } from "next/navigation";
import { FadeIn } from "@/shared/motion/fade-in";
import { SettingsWorkspace } from "@/features/settings/components/settings-workspace";
import { createClient } from "@/server/supabase/server";
import { resolvePlan } from "@/shared/lib/plans";
import { getByokOverview } from "@/server/byok";
import { getSessionUser } from "@/server/session";
import { getT } from "@/server/i18n";
import { zaiConsentOf } from "@/server/consent";
import { orThrow } from "@/server/supabase/query";

export async function generateMetadata() {
  return { title: (await getT()).meta.settings };
}

// Always reflect the latest stored profile, never a cached snapshot.
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const supabase = await createClient();

  const [profileResult, { configuredProviders, activeProvider, customProvider }] = await Promise.all([
    supabase
      .from("profiles")
      .select("display_name, plan, is_admin, about_me")
      .eq("id", user.id)
      .maybeSingle(),
    getByokOverview(supabase, user.id),
  ]);
  const { data: profile } = orThrow(profileResult, "profiles");

  const t = await getT();
  const email = user.email ?? "";
  const displayName = profile?.display_name ?? email.split("@")[0] ?? "";
  const { plan, isAdmin } = resolvePlan(profile);

  return (
    <div>
      <FadeIn>
        <h1 className="text-[32px] md:text-[40px] leading-[1.05] tracking-[-0.03em] font-semibold text-foreground">
          {t.pages.settings.title}
        </h1>
        {/* "Defaults" was the name of the removed "Default tools" card (settings-workspace.tsx). */}
        <p className="mt-1.5 text-[14px] text-secondary mb-8">
          {t.pages.settings.subtitle}
        </p>
      </FadeIn>

      <SettingsWorkspace
        userId={user.id}
        email={email}
        initialDisplayName={displayName}
        plan={plan}
        isAdmin={isAdmin}
        memberSince={user.created_at ?? null}
        configuredProviders={configuredProviders}
        activeProvider={activeProvider}
        customProvider={customProvider}
        zaiConsentAt={zaiConsentOf(user.app_metadata)?.at ?? null}
        aboutMe={profile?.about_me ?? ""}
      />
    </div>
  );
}
