"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { m, AnimatePresence } from "framer-motion";
import {
  User,
  Languages,
  Building2,
  KeyRound,
  Lock,
  Database,
  ShieldAlert,
  ShieldCheck,
  ArrowUpRight,
  Loader2,
  Check,
  SunMoon,
  Terminal,
} from "lucide-react";
import { Input } from "@/shared/ui/input";
import { Button } from "@/shared/ui/button";
import { useToast } from "@/shared/ui/toast";
import { DeleteAccount } from "@/features/settings/components/delete-account";
import { ChangePassword } from "@/features/settings/components/change-password";
import { DataExport } from "@/features/settings/components/data-export";
import { ZaiConsent } from "@/features/settings/components/zai-consent";
import { ThemePreference } from "@/features/settings/components/theme-preference";
import { ApiKeys } from "@/features/settings/components/api-keys";
import { TerminalSessions } from "@/features/settings/components/terminal-sessions";
import { TwoFactor } from "@/features/settings/components/two-factor";
import { AboutMe } from "@/features/settings/components/about-me";
import { AdminBadge } from "@/shared/ui/admin-badge";
import type { CustomProviderMeta } from "@/shared/lib/byok-types";
import { effectiveLimits, type PlanKey } from "@/shared/lib/plans";
import { createClient } from "@/shared/supabase/client";
import type { TablesUpdate } from "@/shared/supabase/database.types";
import { cn } from "@/shared/lib/utils";
import { useLocale, useT } from "@/shared/i18n/provider";
import { LOCALE_TAGS } from "@/shared/i18n/locales";
import { LanguagePreference } from "@/features/settings/components/language-preference";
import { Field, InfoRow, SettingsCard } from "@/features/settings/components/settings-card";
import { storableText } from "@/shared/lib/storable-text";
type ByokProvider = "anthropic" | "openai" | "gemini" | "custom";

export function SettingsWorkspace({
  userId,
  email,
  initialDisplayName,
  plan,
  isAdmin = false,
  memberSince,
  configuredProviders,
  activeProvider,
  customProvider,
  zaiConsentAt = null,
  aboutMe = "",
}: {
  userId: string;
  email: string;
  initialDisplayName: string;
  plan: PlanKey;
  /** A role (profiles.is_admin), not a plan: only it gets a badge ("Admin"). */
  isAdmin?: boolean;
  memberSince: string | null;
  /** Which BYOK providers this user already has a key stored for. */
  configuredProviders: ByokProvider[];
  /** Which stored key actually runs this user's chats. */
  activeProvider: ByokProvider | null;
  /** The user's custom-endpoint BYOK config (no key), if any. */
  customProvider: CustomProviderMeta | null;
  /** When the account consented to the transfer to Z.ai (server/consent.ts), otherwise null. */
  zaiConsentAt?: string | null;
  /** What Finn should know about the person (profiles.about_me), empty without details. */
  aboutMe?: string;
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const { toast } = useToast();

  // The key hint in the chat links to /settings#api-keys. On a client navigation Next scrolls to the anchor only if the target
  // already stands when the route changes; this page fades in first, though. So scroll there once ourselves after the mount.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return;
    const frame = requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  // Current edits vs. the saved baseline. The baseline advances on a successful
  // save so the dirty state (and the save bar) reset without a full reload.
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [baseName, setBaseName] = useState(initialDisplayName);
  const [saving, setSaving] = useState(false);

  const nameTrimmed = displayName.trim();
  const nameDirty = nameTrimmed !== baseName.trim();
  const nameValid = nameTrimmed.length > 0;
  const dirty = nameDirty;
  const canSave = dirty && !saving && !(nameDirty && !nameValid);

  function cancel() {
    setDisplayName(baseName);
  }

  async function save() {
    if (!canSave) return;
    setSaving(true);

    const patch: TablesUpdate<"profiles"> = {};
    if (nameDirty && nameValid) patch.display_name = storableText(nameTrimmed);

    const supabase = createClient();
    const { error } = await supabase.from("profiles").update(patch).eq("id", userId);
    setSaving(false);

    if (error) {
      toast({
        title: t.settings.saveFailed,
        description: t.settings.tryAgain,
        variant: "error",
      });
      return;
    }

    // Advance the baseline to the just-saved (trimmed) values so the bar slides
    // away and the visible fields reflect exactly what was stored.
    setDisplayName(nameTrimmed);
    setBaseName(nameTrimmed);
    toast({ title: t.settings.saved, variant: "success" });
    router.refresh();
  }

  const memberSinceLabel = useMemo(() => {
    if (!memberSince) return "-";
    return new Intl.DateTimeFormat(LOCALE_TAGS[locale].intl, {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(memberSince));
  }, [memberSince, locale]);

  return (
    <>
      <div className="space-y-4 pb-28">
        {/* Row: Profile + Workspace */}
        <div className="grid gap-4 md:grid-cols-2">
          <SettingsCard
            Icon={User}
            accent="--accent"
            title={t.settings.profile}
            description={t.settings.profileHint}
          >
            <div className="space-y-4">
              <Field label={t.settings.displayName}>
                <Input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={t.settings.displayNamePlaceholder}
                  aria-label={t.settings.displayName}
                  maxLength={60}
                  autoComplete="name"
                  className={cn(
                    nameDirty && !nameValid && "border-destructive/55 focus:border-destructive/70 focus:ring-destructive/20"
                  )}
                />
                {nameDirty && !nameValid && (
                  <p className="text-[12px] text-destructive/90">{t.settings.nameEmpty}</p>
                )}
              </Field>

              <Field label={t.settings.email}>
                <div className="flex h-11 items-center rounded-lg border border-border bg-surface px-3.5 text-sm text-secondary">
                  {email}
                </div>
                {/* The address can't be changed by oneself (#155): a new one needs a confirmation to the old and the new address, which this service doesn't send. Until then the way through the contact form, also in /docs/account-and-data. */}
                <p className="text-[12px] text-tertiary">
                  {t.settings.emailHint} {t.settings.emailChange}{" "}
                  <Link
                    href="/contact"
                    className="text-accent-text underline underline-offset-2 transition-colors hover:text-accent-text/80"
                  >
                    {t.settings.emailChangeLink}
                  </Link>
                </p>
              </Field>
            </div>
          </SettingsCard>

          <SettingsCard
            Icon={Building2}
            accent="--accent"
            title={t.settings.workspace}
            description={t.settings.workspaceHint}
            headerRight={isAdmin ? <AdminBadge /> : undefined}
          >
            <div className="divide-y divide-border">
              <InfoRow label={t.settings.role} value={t.settings.owner} />
              <InfoRow label={t.settings.memberSince} value={memberSinceLabel} />
            </div>
            <Link
              href="/usage"
              className="touch-hit-y relative mt-4 inline-flex items-center gap-1 text-[13px] font-medium text-accent-text transition-colors hover:text-accent-text/80"
            >
              {t.settings.viewUsage}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </SettingsCard>
        </div>

        {/* Appearance, a deliberate workspace preference, not a header toggle. */}
        <SettingsCard
          Icon={SunMoon}
          accent="--accent"
          title={t.settings.appearance}
          description={t.settings.appearanceHint}
        >
          <ThemePreference />
        </SettingsCard>

        <AboutMe userId={userId} initialAboutMe={aboutMe} />

        {/* Language: the same choice as in the account menu, here for everyone who looks for it in the settings. */}
        <SettingsCard
          id="language"
          Icon={Languages}
          accent="--accent"
          title={t.settings.language}
          description={t.settings.languageHint}
        >
          <LanguagePreference />
        </SettingsCard>

        <SettingsCard
          id="api-keys"
          Icon={KeyRound}
          accent="--accent"
          title={t.settings.apiKeys}
          description={t.settings.apiKeysHint}
        >
          <ApiKeys
            configured={configuredProviders}
            active={activeProvider}
            customProvider={customProvider}
          />
          <p className="mt-3 text-[12px] text-tertiary">{t.settings.apiKeysNote}</p>
        </SettingsCard>

        {/* Security */}
        <SettingsCard
          Icon={Lock}
          accent="--accent"
          title={t.settings.security}
          description={t.settings.securityHint}
        >
          <div className="space-y-5">
            <ChangePassword />
            <div className="border-t border-border pt-5">
              <h3 className="mb-2 text-[14px] font-medium text-foreground">{t.settings.twoFactor.title}</h3>
              <TwoFactor />
            </div>
          </div>
        </SettingsCard>

        <SettingsCard
          id="terminals"
          Icon={Terminal}
          accent="--accent"
          title={t.settings.terminalSessions.title}
          description={t.settings.terminalSessions.hint}
        >
          <TerminalSessions />
        </SettingsCard>

        {/* Consent to the transfer to Z.ai (server key: free prompts and admins). Only where the server key runs without the free allowance (admin), or where consent was given once, so a revocation always stays possible (#153). An account with its own key sends nothing to Z.ai and shouldn't give anything for it; whoever uses free prompts consents in the chat. */}
        {(effectiveLimits(plan, isAdmin).chatMessages > 0 || zaiConsentAt !== null) && (
          <SettingsCard
            Icon={ShieldCheck}
            accent="--accent"
            title={t.settings.zaiConsent.title}
            description={t.settings.zaiConsent.hint}
          >
            <ZaiConsent consentAt={zaiConsentAt} />
          </SettingsCard>
        )}

        {/* Your data: self-service export (Betriebs-Audit 04.10.2026) */}
        <SettingsCard
          Icon={Database}
          accent="--accent"
          title={t.settings.dataExport.title}
          description={t.settings.dataExport.hint}
        >
          <DataExport />
        </SettingsCard>

        {/* Danger zone */}
        <SettingsCard
          Icon={ShieldAlert}
          accent="--destructive"
          title={t.settings.danger}
          description={t.settings.dangerHint}
        >
          <DeleteAccount email={email} />
        </SettingsCard>
      </div>

      {/* Sticky save bar, Stripe / Linear style. M-19 (Audit 06.09.2026):
          used to hardcode md:pl-[280px] — didn't match the sidebar's actual
          default (264px), let alone its resizable (220-380px) or collapsed
          (68px) states. --sidebar-w is kept live by sidebar.tsx; the
          fallback only ever applies for the one frame before that effect
          runs, and this bar never renders that early (it needs `dirty`
          first, well after mount). */}
      <AnimatePresence>
        {dirty && (
          <m.div
            initial={{ y: 28, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 28, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className="pointer-events-none fixed inset-x-0 bottom-5 z-50 px-6 md:pl-(--sidebar-w,264px) md:pr-10"
          >
            <div className="pointer-events-auto flex max-w-[1080px] items-center justify-between gap-4 rounded-2xl border border-border glass-strong px-4 py-3 shadow-[0_24px_70px_-24px_rgba(0,0,0,0.85)]">
              <div className="flex items-center gap-2.5">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-warning opacity-70" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-warning" />
                </span>
                <span className="text-[13.5px] font-medium text-foreground">
                  {t.settings.unsaved}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" onClick={cancel} disabled={saving}>
                  {t.settings.discard}
                </Button>
                <Button size="sm" onClick={() => void save()} disabled={!canSave}>
                  {saving ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {t.settings.savingEllipsis}
                    </>
                  ) : (
                    <>
                      <Check className="h-4 w-4" />
                      {t.common.save}
                    </>
                  )}
                </Button>
              </div>
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </>
  );
}
