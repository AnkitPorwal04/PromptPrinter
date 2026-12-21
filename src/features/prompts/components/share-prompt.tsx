"use client";

import { useState } from "react";
import { Check, Copy, Link2, Loader2, TriangleAlert } from "lucide-react";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { useToast } from "@/shared/ui/toast";
import { useCopyToClipboard } from "@/shared/lib/use-copy-to-clipboard";
import { publicRisks, riskSummary, type ShareStatus } from "@/shared/lib/prompt-share-status";
import { useT } from "@/shared/i18n/provider";

// Sharing a saved prompt by link (/shared/<token>, server/prompt-share.ts). Before the first share a dialog asks: the text becomes
// public, anyone with the link can read it. If the prompt check finds keys or personal details, that stands in the same dialog;
// title and text are checked, because the page under the link shows the title as a heading above the text. Once shared, the bar
// shows the link to copy and the button to revoke. Whether it is shared is loaded by the unfolded card
// (features/prompts/hooks/use-share-status.ts); the bar shows that state and reports every change back, so renaming, editing and
// history check against the same state. If it couldn't be read, the bar says so and shows a reload button, never "private": a
// shared prompt would otherwise look private, and the link would stay open without the person seeing it.

export function SharePrompt({
  promptId,
  title,
  content,
  share: state,
  onShareChange,
  onReload,
}: {
  promptId: string;
  title: string;
  content: string;
  share: ShareStatus;
  onShareChange: (next: ShareStatus) => void;
  onReload: () => void;
}) {
  const t = useT();
  const { toast } = useToast();
  const { copied, copy } = useCopyToClipboard();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const endpoint = `/api/prompts/${promptId}/share`;

  async function call(method: "POST" | "DELETE"): Promise<string | null | undefined> {
    const res = await fetch(endpoint, { method });
    if (!res.ok) return undefined;
    const body = (await res.json()) as { token: string | null };
    return body.token;
  }

  async function share() {
    setBusy(true);
    const token = await call("POST").catch(() => undefined);
    setBusy(false);
    setConfirming(false);
    if (!token) {
      toast({ title: t.share.failed, variant: "error" });
      return;
    }
    onShareChange({ status: "shared", token });
    // The toast says "copied" only if the clipboard accepted it (without focus or permission it refuses).
    const copiedLink = await copy(linkFor(token), { quiet: true });
    toast({ title: copiedLink ? t.share.shared : t.share.sharedNotCopied, variant: "success" });
  }

  async function revoke() {
    setBusy(true);
    const result = await call("DELETE").catch(() => undefined);
    setBusy(false);
    if (result === undefined) {
      toast({ title: t.share.failed, variant: "error" });
      return;
    }
    onShareChange({ status: "private" });
    toast({ title: t.share.revoked, variant: "success" });
  }

  // What is checked is what stands under the link: the title as heading, the text below.
  const risks = confirming ? publicRisks(`${title}\n${content}`) : [];

  return (
    <div>
      {state.status === "shared" ? (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-3 py-2">
          <Link2 className="h-3.5 w-3.5 shrink-0 text-accent-text" aria-hidden />
          <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-secondary">{linkFor(state.token)}</span>
          <button
            type="button"
            onClick={() => copy(linkFor(state.token))}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] font-medium text-accent-text transition-colors hover:bg-accent-subtle"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? t.common.copied : t.share.copyLink}
          </button>
          <button
            type="button"
            onClick={() => void revoke()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] text-tertiary transition-colors hover:bg-surface-hover hover:text-destructive disabled:opacity-50"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
            {t.share.revoke}
          </button>
        </div>
      ) : state.status === "error" ? (
        <div className="flex items-center justify-between gap-2 border-t border-border px-3 py-2">
          <span role="status" className="px-1 text-[12px] text-secondary">
            {t.share.statusFailed}
          </span>
          <button
            type="button"
            onClick={onReload}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] font-medium text-accent-text transition-colors hover:bg-accent-subtle"
          >
            {t.share.retry}
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 border-t border-border px-3 py-2">
          <span className="px-1 text-[12px] text-tertiary">{t.share.privateHint}</span>
          <button
            type="button"
            onClick={() => setConfirming(true)}
            disabled={state.status === "loading"}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] font-medium text-accent-text transition-colors hover:bg-accent-subtle disabled:opacity-50"
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden />
            {t.share.action}
          </button>
        </div>
      )}

      <ConfirmDialog
        open={confirming}
        tone="neutral"
        title={t.share.confirmTitle}
        description={
          <>
            <span className="block">{t.share.confirmBody}</span>
            {risks.length > 0 && (
              <span className="mt-3 flex gap-2 rounded-lg bg-warning/10 px-3 py-2 text-[13px] text-foreground">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
                <span>
                  {t.share.riskIntro} {riskSummary(risks, t.chat.promptCheck)}
                </span>
              </span>
            )}
          </>
        }
        confirmLabel={t.share.confirm}
        busyLabel={t.share.sharing}
        busy={busy}
        onConfirm={() => void share()}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}

function linkFor(token: string): string {
  return `${window.location.origin}/shared/${token}`;
}
