import { GuideShell } from "@/features/marketing/components/guide/guide-shell";
import { messagesFor } from "@/server/i18n";
import { I18nProvider } from "@/shared/i18n/provider";

// The prompting guide is English like the whole website. The provider serves the copy buttons: their hook takes its error message
// from the app's dictionary, without a provider that would be German.
const en = messagesFor("en");

export default function PromptingGuideLayout({ children }: { children: React.ReactNode }) {
  return (
    <I18nProvider locale="en" messages={en}>
      <GuideShell>{children}</GuideShell>
    </I18nProvider>
  );
}
