"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, NotebookPen, Layers } from "lucide-react";
import { Label } from "@/shared/ui/label";
import { createClient } from "@/shared/supabase/client";
import { useToast } from "@/shared/ui/toast";
import { cn } from "@/shared/lib/utils";
import { ProjectFiles } from "@/features/projects/components/project-files";
import { ProjectBrainCard } from "@/features/projects/components/project-brain";
import type { ProjectFile } from "@/features/projects/lib/project-files";
import type { ProjectBrain } from "@/shared/lib/project-brain";
import { projectKind, structureFields, type ProjectKind } from "@/shared/lib/project-kind";
import { useT } from "@/shared/i18n/provider";
import { storableText } from "@/shared/lib/storable-text";

// The workspace context rail (REDESIGN.md, Phase 3+4): the living briefing of
// a project. Instructions (free text) and Structure (fixed optional fields)
// save on blur via the browser client (RLS scopes writes to the owner),
// every project chat reads them server-side on the next turn, so there is
// nothing to sync beyond the DB row. Files (phase 4) is a real upload list,
// injected into chats by buildProjectContext.
//
// Removed on request (2026-09-28): an "Ergebnisse" status card used to sit
// here, linking to /projects/[id]/results. It didn't communicate its own
// purpose ("what even are Ergebnisse") and the underlying saved prompts stay
// fully reachable at /prompts (the unscoped library, see that page's own
// comment) — this only dropped the confusing project-scoped shortcut, not
// the feature or the route itself.

// No example placeholders in the fields ("e.g. Next.js, React"): they read like instructions that need explaining themselves, the
// label on the left already says what is meant. "Weiteres" stays the exception, its label alone would be too vague to fill the
// field. Which fields exist depends on the project's kind (shared/lib/project-kind.ts): audience, tone and background for every
// one, frontend to database only for a software project. Labels come from the dictionary (t.projects.structureFields); the key is
// also the name in the stored projects.context.

const INSTRUCTIONS_MAX = 4000;

type SaveState = "idle" | "saving" | "saved" | "error";

export function ProjectRail({
  projectId,
  userId,
  projectType,
  initialInstructions,
  initialContext,
  files,
  brain,
  brainDigest,
}: {
  projectId: string;
  /**
   * Owner, for the explicit user_id next to RLS (defense in depth). Comes from the workspace layout, which has the ID anyway, so the
   * safeguard costs no extra auth round trip.
   */
  userId: string;
  /** `projects.type`: 'software' or 'general', see shared/lib/project-kind.ts. */
  projectType: string;
  initialInstructions: string | null;
  initialContext: Record<string, string>;
  files: ProjectFile[];
  /** State of the project memory, read on the server. */
  brain: ProjectBrain;
  /** Fingerprint of the sources now: "outdated" follows from it. */
  brainDigest: string;
}) {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [instructions, setInstructions] = useState(initialInstructions ?? "");
  const [context, setContext] = useState<Record<string, string>>(initialContext);
  const [kind, setKind] = useState<ProjectKind>(projectKind(projectType));
  // Anweisungen and Struktur save independently, editing one no longer
  // fires a write of the other's last-known value just because they used to
  // share one persist() call. Each keeps its own in-flight indicator and its
  // own "did this actually change" snapshot.
  const [instructionsSaveState, setInstructionsSaveState] = useState<SaveState>("idle");
  const [contextSaveState, setContextSaveState] = useState<SaveState>("idle");
  const persistedInstructions = useRef(initialInstructions ?? "");
  const persistedContext = useRef(initialContext);

  // The two "saved" ticks fade out by themselves after two seconds. The timers are collected and cleared on unmount, as with the
  // scroll listener in the chat, so a closure doesn't outlive the rail.
  const fadeTimers = useRef<number[]>([]);
  const fadeOutLater = (fn: () => void) => {
    fadeTimers.current.push(window.setTimeout(fn, 2000));
  };
  useEffect(() => {
    const timers = fadeTimers;
    return () => timers.current.forEach(window.clearTimeout);
  }, []);

  async function persistInstructions(next: string) {
    const trimmed = storableText(next).trim();
    if (trimmed === persistedInstructions.current.trim()) return;

    setInstructionsSaveState("saving");
    const supabase = createClient();
    const { error } = await supabase
      .from("projects")
      .update({ instructions: trimmed.length > 0 ? trimmed : null })
      .eq("id", projectId)
      .eq("user_id", userId);
    if (error) {
      setInstructionsSaveState("error");
      toast({
        title: t.projects.saveFailed,
        description: t.projects.instructionsSaveFailed,
        variant: "error",
      });
      return;
    }
    persistedInstructions.current = trimmed;
    setInstructionsSaveState("saved");
    fadeOutLater(() => setInstructionsSaveState((s) => (s === "saved" ? "idle" : s)));
    router.refresh();
  }

  async function persistContext(nextContext: Record<string, string>) {
    const cleanContext: Record<string, string> = {};
    for (const [k, v] of Object.entries(nextContext)) {
      if (storableText(v).trim()) cleanContext[k] = storableText(v).trim();
    }
    if (JSON.stringify(cleanContext) === JSON.stringify(persistedContext.current)) return;

    setContextSaveState("saving");
    const supabase = createClient();
    const { error } = await supabase
      .from("projects")
      .update({ context: cleanContext })
      .eq("id", projectId)
      .eq("user_id", userId);
    if (error) {
      setContextSaveState("error");
      toast({
        title: t.projects.saveFailed,
        description: t.projects.structureSaveFailed,
        variant: "error",
      });
      return;
    }
    persistedContext.current = cleanContext;
    setContextSaveState("saved");
    fadeOutLater(() => setContextSaveState((s) => (s === "saved" ? "idle" : s)));
    router.refresh();
  }

  // The project's kind lives in projects.type and switches fields and memory. The change applies at once in the display and is taken
  // back if saving fails.
  async function changeKind(next: ProjectKind) {
    const previous = kind;
    setKind(next);
    const supabase = createClient();
    const { error } = await supabase
      .from("projects")
      .update({ type: next })
      .eq("id", projectId)
      .eq("user_id", userId);
    if (error) {
      setKind(previous);
      toast({
        title: t.projects.saveFailed,
        description: t.projects.kindSaveFailed,
        variant: "error",
      });
      return;
    }
    router.refresh();
  }

  return (
    <aside className="space-y-4" aria-label={t.projects.contextLabel}>
      {/* On top: the memory is what sets a project apart from an ordinary chat, so it must not be the least visible element of the rail. The GitHub field in the card is the faster way than an upload anyway. */}
      <ProjectBrainCard
        projectId={projectId}
        brain={brain}
        currentDigest={brainDigest}
        sourceCount={files.length}
        kind={kind}
      />

      <section className="card-surface p-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-[13px] font-medium text-foreground">
            <NotebookPen className="h-[15px] w-[15px] text-muted-foreground" strokeWidth={1.8} />
            {t.projects.instructions}
          </h2>
          <SaveIndicator state={instructionsSaveState} />
        </div>
        <textarea
          value={instructions}
          maxLength={INSTRUCTIONS_MAX}
          rows={5}
          placeholder={t.projects.instructionsPlaceholder}
          onChange={(e) => setInstructions(e.target.value)}
          onBlur={() => void persistInstructions(instructions)}
          aria-label={t.projects.instructionsLabel}
          className="w-full resize-y rounded-lg border border-border bg-surface px-3 py-2.5 text-[13px] leading-relaxed text-foreground placeholder:text-secondary transition-colors focus:border-ring focus:outline-hidden focus:ring-2 focus:ring-ring/20"
        />
      </section>

      <section className="card-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-[13px] font-medium text-foreground">
            <Layers className="h-[15px] w-[15px] text-muted-foreground" strokeWidth={1.8} />
            {t.projects.structure}
          </h2>
          <SaveIndicator state={contextSaveState} />
        </div>
        <label className="mb-3 flex cursor-pointer items-start gap-2.5 text-[12.5px] leading-snug text-foreground">
          <input
            type="checkbox"
            checked={kind === "software"}
            onChange={(e) => void changeKind(e.target.checked ? "software" : "general")}
            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-accent"
          />
          <span>
            {t.projects.kindSoftware}
            <span className="mt-0.5 block text-[12px] text-secondary">
              {t.projects.kindSoftwareHint}
            </span>
          </span>
        </label>
        <div className="space-y-2.5">
          {structureFields(kind, context).map((key) => (
            <div key={key} className="grid grid-cols-[88px_1fr] items-center gap-2">
              <Label htmlFor={`ctx-${key}`} className="text-[12px] text-muted-foreground">
                {t.projects.structureFields[key]}
              </Label>
              <input
                id={`ctx-${key}`}
                value={context[key] ?? ""}
                maxLength={120}
                placeholder={key === "notes" ? t.projects.notesPlaceholder : undefined}
                onChange={(e) => setContext((c) => ({ ...c, [key]: e.target.value }))}
                onBlur={() => void persistContext(context)}
                className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[12.5px] text-foreground placeholder:text-tertiary transition-colors focus:border-ring focus:outline-hidden focus:ring-2 focus:ring-ring/20"
              />
            </div>
          ))}
        </div>
        {/* Only before anything's filled in, once a field carries content,
            "alles optional" has already been learned by using it. */}
        {Object.values(context).every((v) => !v?.trim()) && (
          <p className="mt-2.5 text-[12px] leading-relaxed text-secondary">
            {t.projects.structureOptional}
          </p>
        )}
      </section>

      <ProjectFiles projectId={projectId} userId={userId} initialFiles={files} />
    </aside>
  );
}

function SaveIndicator({ state }: { state: SaveState }) {
  const t = useT();
  if (state === "idle") return null;
  return (
    <span
      role="status"
      className={cn(
        "inline-flex items-center gap-1 text-[12px]",
        state === "error" ? "text-destructive" : "text-muted-foreground"
      )}
    >
      {state === "saving" && <Loader2 className="h-3 w-3 animate-spin" />}
      {state === "saved" && <Check className="h-3 w-3 text-success" />}
      {state === "saving"
        ? t.projects.saving
        : state === "saved"
          ? t.common.saved
          : t.projects.saveError}
    </span>
  );
}
