"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FolderInput, FolderKanban, Loader2 } from "lucide-react";
import { useToast } from "@/shared/ui/toast";
import { createClient } from "@/shared/supabase/client";
import { captureError } from "@/shared/lib/observability";
import { useT } from "@/shared/i18n/provider";
import { fmt } from "@/shared/i18n/format";

// Lets a global chat become a project chat after the fact, when a free
// conversation turns into real project work (REDESIGN.md, "In Projekt
// verschieben"). A plain conversations.project_id update via the RLS-scoped
// browser client, no new table, no API route.

type ProjectOption = { id: string; name: string };

export function MoveToProjectButton({
  chatId,
  userId,
  chatTitle,
}: {
  chatId: string;
  /** Owner, for the explicit user_id next to RLS (defense in depth). */
  userId: string;
  chatTitle: string;
}) {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [movingId, setMovingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open || loaded || failed) return;
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("projects")
        .select("id, name")
        .order("updated_at", { ascending: false })
        .limit(50);
      if (!cancelled) {
        setProjects((data as ProjectOption[] | null) ?? []);
        // After a read error a hint with "Try again" stands there, not "no projects" and no spinner that never stops. The next opening asks
        // again too.
        if (error) {
          captureError("move_to_project.load_failed", error);
          setFailed(true);
        } else setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, loaded, failed]);

  useEffect(() => {
    if (!open) setFailed(false);
  }, [open]);

  async function moveTo(project: ProjectOption) {
    if (movingId) return;
    setMovingId(project.id);
    const supabase = createClient();
    const { error } = await supabase
      .from("conversations")
      .update({ project_id: project.id })
      .eq("id", chatId)
      .eq("user_id", userId);
    setMovingId(null);
    if (error) {
      toast({
        title: t.chat.moveFailed,
        description: t.chat.tryAgain,
        variant: "error",
      });
      return;
    }
    setOpen(false);
    toast({
      title: t.chat.moved,
      description: fmt(t.chat.movedBody, { chat: chatTitle, project: project.name }),
      variant: "success",
    });
    router.refresh();
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={fmt(t.chat.moveLabel, { title: chatTitle })}
        aria-haspopup="true"
        aria-expanded={open}
        className="touch-hit-y relative flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
      >
        <FolderInput className="h-3.5 w-3.5" />
      </button>

      {open && (
        <>
          <button
            aria-label={t.common.close}
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div className="absolute right-0 z-50 mt-1.5 w-64 overflow-hidden rounded-xl border border-border bg-surface-raised shadow-elevated">
            <div className="border-b border-border px-3.5 py-2.5 text-[12.5px] font-medium text-foreground">
              {t.chat.moveTitle}
            </div>
            {failed ? (
              <div className="flex items-center justify-between gap-2 px-3.5 py-3 text-[12.5px] text-muted-foreground">
                <span role="status">{t.chat.moveLoadFailed}</span>
                <button
                  type="button"
                  onClick={() => setFailed(false)}
                  className="shrink-0 rounded-md px-2 py-1 font-medium text-accent-text hover:bg-accent-subtle"
                >
                  {t.common.retry}
                </button>
              </div>
            ) : !loaded ? (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              </div>
            ) : projects.length === 0 ? (
              <div className="px-3.5 py-3 text-[12.5px] leading-relaxed text-muted-foreground">
                {t.chat.moveNoProjects}{" "}
                <Link
                  href="/projects"
                  className="text-accent-text underline underline-offset-2 hover:text-accent-text"
                  onClick={() => setOpen(false)}
                >
                  {t.chat.moveCreateOne}
                </Link>{" "}
                {t.chat.moveComeBack}
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto py-1">
                {projects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void moveTo(p)}
                    disabled={movingId !== null}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13px] text-foreground/85 transition-colors hover:bg-surface-hover disabled:opacity-50"
                  >
                    <FolderKanban className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    {movingId === p.id && (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
