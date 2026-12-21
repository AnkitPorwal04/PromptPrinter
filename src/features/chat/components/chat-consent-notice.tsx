"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { useT } from "@/shared/i18n/provider";

// Without an own key (free prompts, admin accounts) every message goes to Z.ai (Singapore). The account needs explicit consent
// first (server/consent.ts). The server checks it on every turn; if it answers 403 consentRequired, this notice stands in place of
// the error banner and the typed message waits in the input. "Agree and send" stores the consent and sends the message right away.
export function ChatConsentNotice({ onGranted }: { onGranted: () => Promise<void> | void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function accept() {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch("/api/consent/zai", { method: "POST" });
      if (!res.ok) {
        setFailed(true);
        return;
      }
      await onGranted();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="chat-consent-notice-title"
      className="rounded-2xl border border-accent/30 bg-accent-subtle px-4 py-4 md:px-5"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent-text">
          <ShieldCheck className="h-4 w-4" strokeWidth={2} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p id="chat-consent-notice-title" role="status" className="text-[14px] font-medium text-foreground">
            {t.chat.consentTitle}
          </p>
          <p className="mt-1 text-[13px] leading-relaxed text-secondary">
            {t.chat.consentBody}{" "}
            <a
              href="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent-text underline underline-offset-2"
            >
              {t.chat.consentPrivacy}
            </a>
          </p>

          {failed && (
            <p role="alert" className="mt-2 text-[13px] text-destructive">
              {t.chat.consentFailed}
            </p>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void accept()} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : t.chat.consentAccept}
            </Button>
            <Button asChild size="sm" variant="ghost">
              <Link href="/settings#api-keys">{t.chat.consentOwnKey}</Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
