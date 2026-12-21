"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Loader2, Trash2, Upload } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { useToast } from "@/shared/ui/toast";
import { createClient } from "@/shared/supabase/client";
import {
  ALLOWED_FILE_EXTENSIONS,
  MAX_FILES_PER_PROJECT,
  MAX_PROJECT_FILE_BYTES,
  hasAllowedExtension,
  maxBytesFor,
  type ProjectFile,
} from "@/features/projects/lib/project-files";
import { formatBytes, randomId } from "@/shared/lib/utils";
import { useLocale, useT } from "@/shared/i18n/provider";
import { LOCALE_TAGS } from "@/shared/i18n/locales";
import { fmt } from "@/shared/i18n/format";

// Workspace files (REDESIGN.md, phase 4): small text context files that buildProjectContext injects directly into every project
// chat. Deliberately narrow, no file manager but targeted context. Upload/delete run directly through the browser client
// (RLS-scoped), no API route of their own needed.

export function ProjectFiles({
  projectId,
  userId,
  initialFiles,
}: {
  projectId: string;
  /** Owner, for the explicit user_id next to RLS (defense in depth). */
  userId: string;
  initialFiles: ProjectFile[];
}) {
  const t = useT();
  const { intl } = LOCALE_TAGS[useLocale()];
  const size = (bytes: number) => formatBytes(bytes, intl);
  const router = useRouter();
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState(initialFiles);
  const [uploading, setUploading] = useState(false);
  // QA finding A-2: a Tab-reachable, irreversible delete with no confirmation
  // step, unlike project and account deletion. The file awaiting confirmation
  // in the dialog. There is no separate "currently deleting" id any more — the
  // delete is optimistic, so confirming it removes the row and closes the
  // dialog in the same tick and nothing is ever in an in-flight state on screen.
  const [pendingDelete, setPendingDelete] = useState<ProjectFile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const atLimit = files.length >= MAX_FILES_PER_PROJECT;

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset so picking the same file again still fires onChange.
    e.target.value = "";
    if (!file) return;

    setError(null);
    if (atLimit) {
      setError(fmt(t.projects.filesMax, { max: MAX_FILES_PER_PROJECT }));
      return;
    }
    if (!hasAllowedExtension(file.name)) {
      setError(t.projects.fileUnsupported);
      return;
    }
    // Per kind, not per file: a lockfile may be large, a screenshot larger still, a configuration file not (maxBytesFor).
    const maxBytes = maxBytesFor(file.name);
    if (file.size > maxBytes) {
      setError(fmt(t.projects.fileTooLarge, { size: size(maxBytes) }));
      return;
    }
    // The sum is the real barrier, since single files may be 2 MB. Checked locally for instant feedback; migration 0038's trigger
    // actually holds it (two tabs count independently).
    const usedBytes = files.reduce((sum, f) => sum + f.sizeBytes, 0);
    if (usedBytes + file.size > MAX_PROJECT_FILE_BYTES) {
      setError(fmt(t.projects.storageFull, { size: size(MAX_PROJECT_FILE_BYTES) }));
      return;
    }

    setUploading(true);
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("no user");

      // QA finding F-6: `atLimit` above reads local state, which two open
      // tabs each track independently — both can see "9 of 10" and both
      // upload, landing at 11 (the trigger from migration 0022 still catches
      // it at insert time, but only after the storage write already
      // happened). A fresh, server-side count right before that write closes
      // the race a step earlier instead of relying solely on the rollback.
      // Explicit user_id alongside project_id: RLS-only before (Security-Audit
      // finding L-3), and `user.id` is already in hand for the storage path.
      const { count: currentCount, error: countError } = await supabase
        .from("project_files")
        .select("id", { count: "exact", head: true })
        .eq("project_id", projectId)
        .eq("user_id", user.id);
      if (countError) throw countError;
      if ((currentCount ?? 0) >= MAX_FILES_PER_PROJECT) {
        setError(fmt(t.projects.filesMax, { max: MAX_FILES_PER_PROJECT }));
        setUploading(false);
        return;
      }

      const fileId = randomId();
      const safeName = file.name.replace(/[^\w.\-]+/g, "_").slice(-120);
      const path = `${user.id}/${projectId}/${fileId}-${safeName}`;

      const { error: uploadError } = await supabase.storage
        .from("project-files")
        .upload(path, file, { contentType: file.type || "text/plain" });
      if (uploadError) throw uploadError;

      const { error: insertError } = await supabase.from("project_files").insert({
        id: fileId,
        project_id: projectId,
        user_id: user.id,
        name: file.name,
        storage_path: path,
        mime: file.type || null,
        size_bytes: file.size,
      });
      if (insertError) {
        // Roll back the orphaned storage object so a failed insert never
        // leaves untracked junk in the bucket.
        await supabase.storage.from("project-files").remove([path]);
        throw insertError;
      }

      setFiles((prev) => [
        ...prev,
        {
          id: fileId,
          name: file.name,
          storagePath: path,
          sizeBytes: file.size,
          createdAt: new Date().toISOString(),
        },
      ]);
      router.refresh();
    } catch (err) {
      // The trigger's own raise messages (migration 0022) are already the
      // exact German text the client-side checks above show for the same
      // two conditions — surfaced only for those two known, authored
      // messages, never any other Postgres error raw (QA finding U-4's same
      // principle: only ever forward text written for a user to read).
      // Supabase/PostgREST errors are plain objects with a `.message`, not
      // native Error instances, so this can't just check `instanceof Error`.
      const rawMessage =
        err instanceof Error ? err.message : (err as { message?: unknown } | null)?.message;
      const message = typeof rawMessage === "string" ? rawMessage : "";
      if (message.includes("Projekt-Dateilimit erreicht")) {
        setError(fmt(t.projects.filesMax, { max: MAX_FILES_PER_PROJECT }));
      } else if (message.includes("Dateityp nicht erlaubt")) {
        setError(t.projects.fileUnsupported);
      } else if (message.includes("Datei zu gross")) {
        setError(fmt(t.projects.fileTooLarge, { size: size(maxBytesFor(file.name)) }));
      } else if (message.includes("Projekt-Speicherlimit erreicht")) {
        setError(fmt(t.projects.storageFull, { size: size(MAX_PROJECT_FILE_BYTES) }));
      } else {
        setError(t.projects.uploadFailed);
      }
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(f: ProjectFile) {
    setError(null);
    setPendingDelete(null);
    // Optimistic: the row leaves the rail on click and comes back if the
    // delete fails. Same shape as useLibraryFavorites and the saved-prompt
    // list. Restored at its original index rather than appended, since the
    // rail is ordered by created_at and re-appending would silently reorder
    // it. Uploading deliberately stays pessimistic — that one moves real
    // bytes and can genuinely fail on size/type/quota, so its spinner is
    // reporting something real.
    const index = files.findIndex((x) => x.id === f.id);
    setFiles((prev) => prev.filter((x) => x.id !== f.id));
    const restore = () =>
      setFiles((prev) => {
        if (prev.some((x) => x.id === f.id)) return prev;
        const next = prev.slice();
        next.splice(Math.max(0, Math.min(index, next.length)), 0, f);
        return next;
      });

    try {
      const supabase = createClient();
      // DB row first, storage object second. The old order
      // was the wrong way round: if the storage.remove() succeeded but the
      // delete() below failed, the row stayed behind pointing at an object
      // that no longer existed — the file kept showing in the rail, silently
      // empty, and buildFilesContext could only guess why by listing it under
      // "not shown". A row without a storage object is a real, visible bug; an
      // orphaned storage object without a row is invisible and harmless (see
      // P-6), so that is the direction any failure here should fail toward.
      const { error: deleteError } = await supabase
        .from("project_files")
        .delete()
        .eq("id", f.id)
        .eq("user_id", userId);
      if (deleteError) throw deleteError;
      // Best-effort: the row is already gone, so a failure here can only ever
      // leave the harmless kind of orphan, not the visible one above.
      await supabase.storage.from("project-files").remove([f.storagePath]);
      router.refresh();
    } catch {
      restore();
      toast({
        title: t.projects.deleteFailed,
        description: t.projects.tryAgain,
        variant: "error",
      });
    }
  }

  return (
    <section className="card-surface p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[13px] font-medium text-foreground">
          <FileText className="h-[15px] w-[15px] text-muted-foreground" strokeWidth={1.8} />
          {t.projects.files}
        </h2>
        <span className="text-[12px] text-muted-foreground">
          {files.length}/{MAX_FILES_PER_PROJECT}
        </span>
      </div>

      {files.length > 0 && (
        <ul className="mb-2.5 space-y-0.5">
          {files.map((f) => (
            <li
              key={f.id}
              className="group flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-surface-hover"
            >
              <span
                className="min-w-0 flex-1 truncate text-[12.5px] text-foreground/80"
                title={f.name}
              >
                {f.name}
              </span>
              <span className="shrink-0 text-[12px] text-muted-foreground">
                {size(f.sizeBytes)}
              </span>
              <button
                type="button"
                onClick={() => setPendingDelete(f)}
                aria-label={fmt(t.projects.deleteFileLabel, { name: f.name })}
                // Permanently visible below md, same reasoning
                // as chat-list.tsx's row actions: a hover-only reveal leaves
                // touch devices with no dependable way to see this button.
                className="touch-hit relative flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-100 transition-opacity hover:text-destructive focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={ALLOWED_FILE_EXTENSIONS.join(",")}
        className="hidden"
        onChange={(e) => void handleFile(e)}
      />
      <Button
        variant="ghost"
        size="sm"
        onClick={() => inputRef.current?.click()}
        disabled={uploading || atLimit}
        className="w-full"
      >
        {uploading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Upload className="h-3.5 w-3.5" />
        )}
        {atLimit ? t.projects.limitReached : t.projects.uploadFile}
      </Button>

      {/* No format/size hint text: the "Upload file" button is self-explanatory, an explanatory line below would explain the obvious. The native accept filter (ALLOWED_FILE_EXTENSIONS above) and the error message on a rejected upload remain the real guidance. */}
      {error && <p className="mt-2 text-[12px] text-destructive">{error}</p>}

      <ConfirmDialog
        open={pendingDelete !== null}
        title={t.projects.deleteFileTitle}
        description={
          pendingDelete ? fmt(t.projects.deleteFileBody, { name: pendingDelete.name }) : ""
        }
        confirmLabel={t.projects.deleteFile}
        busyLabel={t.common.deleting}
        // Never busy: handleDelete closes this dialog and removes the row
        // synchronously, so there is no in-flight window for it to report.
        busy={false}
        onConfirm={() => {
          if (pendingDelete) void handleDelete(pendingDelete);
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </section>
  );
}
