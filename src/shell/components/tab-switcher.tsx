"use client";

import { primaryNav } from "@/shell/lib/nav";
import { useT } from "@/shared/i18n/provider";
import { PillLink, PillSwitch } from "@/shared/ui/pill-switch";

// The switcher between the sidebar's two destinations. Each pill is a real link, no state in the browser: so `tab` and address
// never drift apart. The labels stand here deliberately in the singular ("Chat"/"Project"), otherwise the app says "Chats"/"Projects"
// (primaryNav, page title, command palette). The mobile menu uses the same component.
export function TabSwitcher({ tab }: { tab: "chats" | "projects" }) {
  const t = useT();
  return (
    <PillSwitch className="mb-4">
      <PillLink
        href={primaryNav[0].href}
        active={tab === "chats"}
        Icon={primaryNav[0].Icon}
        label={t.nav.chatTab}
      />
      <PillLink
        href={primaryNav[1].href}
        active={tab === "projects"}
        Icon={primaryNav[1].Icon}
        label={t.nav.projectTab}
      />
    </PillSwitch>
  );
}
