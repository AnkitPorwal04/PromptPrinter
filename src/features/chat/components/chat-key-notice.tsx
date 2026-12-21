"use client";

import Link from "next/link";
import { KeyRound } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { ApiKeyField } from "@/shared/ui/api-key-field";
import { KeyGuide } from "@/shared/ui/key-guide";
import { useT } from "@/shared/i18n/provider";

// After the free prompts an account chats only with its own key (shared/lib/plans.ts, server/free-trial.ts). The notice therefore
// already sits in the empty chat, not only as an error after sending, and replaces the error banner after a 403: a "Resend" would
// only get the same refusal again.
//
// It explains the way to a free Gemini key and accepts the key right here: the chat stays in view, and the typed idea waits in the
// input until the key is set.
export function ChatKeyNotice({ onConnected, reason = null }: { onConnected?: () => void; reason?: string | null }) {
  const t = useT();
  return (
    <section
      aria-labelledby="chat-key-notice-title"
      className="rounded-2xl border border-accent/30 bg-accent-subtle px-4 py-4 md:px-5"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent-text">
          <KeyRound className="h-4 w-4" strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <p
            id="chat-key-notice-title"
            role="status"
            className="text-[14px] font-medium text-foreground"
          >
            {t.chat.keyNoticeTitle}
          </p>
          {reason && <p className="mt-1 text-[13px] leading-relaxed text-foreground">{reason}</p>}
          <p className="mt-1 text-[13px] leading-relaxed text-secondary">{t.chat.keyNoticeBody}</p>

          <div className="mt-3">
            <KeyGuide
              field={
                <ApiKeyField
                  configured={[]}
                  // The server doesn't recognise the provider (e.g. a Z.ai key): the error message names the advanced option, the link below leads
                  // there. There is no form for it here.
                  onUnrecognized={() => {}}
                  onConnected={onConnected}
                />
              }
            />
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <Button asChild size="sm" variant="ghost">
              <Link href="/settings#api-keys">{t.chat.keyNoticeSettings}</Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
