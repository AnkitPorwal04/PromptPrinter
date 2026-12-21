"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Brain,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/shared/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { GithubIcon } from "@/shared/ui/github-icon";
import { Mascot } from "@/shared/brand/mascot";
import { useToast } from "@/shared/ui/toast";
import { isAnalysisRunning, isBrainStale, type ProjectBrain } from "@/shared/lib/project-brain";
import type { ProjectKind } from "@/shared/lib/project-kind";
import { useT } from "@/shared/i18n/provider";
import { BrainFacts, BrainStatus } from "@/features/projects/components/project-brain-facts";
import { RepoStaleHint } from "@/features/projects/components/repo-stale-hint";
import type { Messages } from "@/shared/i18n/messages/de";

// The context rail card of the project memory.
//
// It is the FIRST card of the rail and visually emphasised: as the fourth card at the very bottom, under instructions, structure
// and files, it would be the least visible element, of all things the feature that sets PromptPrinter apart from an ordinary chat.
// Because it sits on top, it stays compact in the finished state (summary and stack), the single fields unfold under "Details" so
// it doesn't push the instructions down.
//
// Unlike "Instructions" and "Structure", this card doesn't write into the database directly through the browser client:
// project_brains has only a select grant (migration 0037), everything that writes goes through /api/projects/[id]/brain. That is
// exactly the boundary that gives the table its value: the facts come from real sources, not from a claim of the client.

/** The route's error codes as text a person wants to read. */
function errorText(code: string | null, m: Messages["projects"]["brain"]): string {
  const errors: Record<string, string> = m.errors;
  return (code && errors[code]) || m.failed;
}

export function ProjectBrainCard({
  projectId,
  brain,
  currentDigest,
  sourceCount,
  kind,
}: {
  projectId: string;
  brain: ProjectBrain;
  /** Fingerprint of the sources NOW, for "has anything changed since?". */
  currentDigest: string;
  /** Files + repo if any, decides whether there is anything to analyse at all. */
  sourceCount: number;
  /** The project's kind: a repository is offered only for a software project (#154). */
  kind: ProjectKind;
}) {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();

  const [repoUrl, setRepoUrl] = useState(brain.repoUrl ?? "");
  // The server status rules while the page is fresh; `busy` covers only the window between click and router.refresh().
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  // For the DISPLAY (panel, hints): "looks like an analysis is running", stays up to BRAIN_ANALYZING_TIMEOUT_MS (10 minutes), even if
  // the request broke off long ago: purely informative, clears itself as soon as the window expires or the page reloads.
  const running = busy || isAnalysisRunning(brain);
  // ONLY for input field and button: the route itself never checks the status and deliberately allows "Analyse again" at any time (no
  // job system in the project, see brain/route.ts). If the button hung on `running` it would stay locked for up to 10 minutes after a
  // request broke off, although an immediate new attempt would work, and all project chats would run without memory meanwhile.
  const blocked = busy;
  const stale = isBrainStale(brain, currentDigest);
  const ready = brain.status === "ready";
  const hasSources = sourceCount > 0 || repoUrl.trim().length > 0;
  // An already stored repository stays visible and removable even when the "Software project" tick is off again: nothing disappears
  // that is a source of the analysis.
  const showRepo = kind === "software" || Boolean(brain.repoUrl);
  const general = kind !== "software";

  async function analyze() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/brain`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repoUrl: repoUrl.trim() || null }),
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          code?: string;
          detail?: string;
        };
        // `detail` is already translated on the server and leaks nothing, `code` only as a fallback if an answer arrives without detail.
        setError(body.detail ?? errorText(body.code ?? null, t.projects.brain));
        return;
      }

      toast({
        title: t.projects.brain.updated,
        description: t.projects.brain.updatedBody,
        variant: "success",
      });
      router.refresh();
    } catch {
      setError(t.projects.brain.startFailed);
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    setConfirmReset(false);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/brain`, { method: "DELETE" });
      if (!res.ok) throw new Error("delete failed");
      setRepoUrl("");
      router.refresh();
    } catch {
      toast({
        title: t.projects.deleteFailed,
        description: t.projects.tryAgain,
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="relative overflow-hidden rounded-2xl border border-accent/30 bg-surface-raised p-4"
      aria-label={t.projects.brain.label}
    >
      {/* A quiet accent shimmer on top so the card reads as the special one of this rail without getting loud (DESIGN.md: felt, not seen). */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-linear-to-b from-accent-subtle to-transparent"
      />

      <div className="relative">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-[13px] font-medium text-foreground">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent/15 text-accent-text">
              <Brain className="h-3.5 w-3.5" strokeWidth={2} />
            </span>
            {t.projects.brain.title}
            <BrainStatus ready={ready} stale={stale} running={running} />
          </h2>
          {ready && !running && (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              aria-label={t.projects.brain.delete}
              className="touch-hit relative flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {running ? (
          <div className="flex items-center gap-3 py-1">
            {/* Finn reads himself in: the same state as when researching. */}
            <Mascot state="researching" size={36} className="shrink-0" />
            <div className="min-w-0">
              <p className="text-[12.5px] text-foreground">{t.projects.brain.reading}</p>
              <p className="mt-0.5 text-[12px] text-muted-foreground">
                {t.projects.brain.readingHint}
              </p>
            </div>
          </div>
        ) : ready ? (
          <BrainFacts brain={brain} />
        ) : (
          <div className="flex items-start gap-3">
            <Mascot state="curious" size={36} className="shrink-0" />
            <p className="text-[12px] leading-relaxed text-secondary">
              {general ? t.projects.brain.emptyHintGeneral : t.projects.brain.emptyHint}
            </p>
          </div>
        )}

        {stale && !running && (
          <p className="mt-2.5 flex items-start gap-1.5 rounded-md bg-accent-subtle px-2.5 py-2 text-[12px] leading-relaxed text-accent-text">
            <Sparkles className="mt-px h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
            {t.projects.brain.staleHint}
          </p>
        )}

        {ready && !running && !stale && brain.repoUrl && (
          <RepoStaleHint projectId={projectId} analyzedAt={brain.analyzedAt} />
        )}

        {brain.status === "failed" && !running && (
          <p
            role="status"
            className="mt-2.5 flex items-start gap-1.5 text-[12px] leading-relaxed text-destructive"
          >
            <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
            {errorText(brain.errorCode, t.projects.brain)}
          </p>
        )}

        {showRepo && (
          <div className="mt-3 space-y-2">
            <label
              htmlFor="brain-repo"
              className="flex items-center gap-1.5 text-[12px] text-muted-foreground"
            >
              <GithubIcon className="h-3.5 w-3.5" strokeWidth={1.8} />
              {t.projects.brain.repoLabel}
            </label>
            <input
              id="brain-repo"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              disabled={blocked}
              maxLength={300}
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder={t.projects.brain.repoPlaceholder}
              className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[12.5px] text-foreground placeholder:text-tertiary transition-colors focus:border-ring focus:outline-hidden focus:ring-2 focus:ring-ring/20 disabled:opacity-60"
            />
            {/* Public repos only: anything else would need permanent access to foreign source code on the server, that is a question of trust of its own and no extension of this field. */}
            <p className="text-[12px] leading-relaxed text-secondary">
              {t.projects.brain.repoHint}
            </p>
          </div>
        )}

        <Button
          // Before the first analysis and with outdated sources this is THE action of the card, otherwise a calm refresh.
          variant={ready && !stale ? "ghost" : "accent"}
          size="sm"
          onClick={() => void analyze()}
          disabled={blocked || !hasSources}
          className="mt-3 w-full"
        >
          {blocked ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : ready ? (
            <RefreshCw className="h-3.5 w-3.5" />
          ) : (
            <Brain className="h-3.5 w-3.5" />
          )}
          {blocked
            ? t.projects.brain.analyzing
            : ready
              ? t.projects.brain.reanalyze
              : t.projects.brain.analyze}
        </Button>

        {!hasSources && !blocked && (
          <p className="mt-2 text-[12px] leading-relaxed text-secondary">
            {general ? t.projects.brain.noSourcesGeneral : t.projects.brain.noSources}
          </p>
        )}

        {error && (
          <p role="status" className="mt-2 text-[12px] leading-relaxed text-destructive">
            {error}
          </p>
        )}
      </div>

      <ConfirmDialog
        open={confirmReset}
        title={t.projects.brain.deleteConfirmTitle}
        description={t.projects.brain.deleteConfirmBody}
        confirmLabel={t.projects.brain.delete}
        busyLabel={t.common.deleting}
        busy={false}
        onConfirm={() => void reset()}
        onCancel={() => setConfirmReset(false)}
      />
    </section>
  );
}
