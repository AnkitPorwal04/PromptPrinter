"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { useToast } from "@/shared/ui/toast";
import { createClient } from "@/shared/supabase/client";
import {
  attachmentPathsOfProject,
  removeAttachmentObjects,
} from "@/shared/lib/attachment-storage";
import { useT } from "@/shared/i18n/provider";
import { fmt } from "@/shared/i18n/format";

export function DeleteProjectButton({
  projectId,
  projectName,
}: {
  projectId: string;
  projectName: string;
}) {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function handleDelete() {
    if (deleting) return;
    setDeleting(true);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setDeleting(false);
      toast({
        title: t.projects.notSignedIn,
        description: t.projects.signInAgain,
        variant: "error",
      });
      return;
    }

    // The objects in storage don't cascade with the rows: collect the paths now, while the rows exist, and remove the objects only
    // after the project was deleted successfully. If the delete fails, the project stays with its files, instead of keeping rows whose
    // files are already gone. user_id next to project_id as everywhere.
    const { data: files, error: filesError } = await supabase
      .from("project_files")
      .select("storage_path")
      .eq("project_id", projectId)
      .eq("user_id", user.id);
    // Without the paths all of the project's files would stay in the bucket forever: better not to delete at all.
    if (filesError) {
      setDeleting(false);
      toast({
        title: t.projects.deleteFailed,
        description: t.projects.tryAgain,
        variant: "error",
      });
      return;
    }
    const filePaths = (files ?? []).map((f) => f.storage_path);
    // The same for the attachments of this project's chats.
    const attachmentPaths = await attachmentPathsOfProject(supabase, user.id, projectId);

    // Explicit user_id next to RLS, as everywhere else (defense in depth): `user` is already at hand here, so it costs nothing.
    // saved_prompts, chats and project_files cascade away.
    const { error } = await supabase
      .from("projects")
      .delete()
      .eq("id", projectId)
      .eq("user_id", user.id);
    if (error) {
      setDeleting(false);
      toast({
        title: t.projects.deleteFailed,
        description: t.projects.tryAgain,
        variant: "error",
      });
      return;
    }
    if (filePaths.length > 0) await supabase.storage.from("project-files").remove(filePaths);
    await removeAttachmentObjects(supabase, attachmentPaths);
    toast({
      title: t.projects.deleted,
      description: fmt(t.projects.deletedBody, { name: projectName }),
      variant: "success",
    });
    // The detail page no longer exists, leave for the list, which re-fetches.
    router.push("/projects");
    router.refresh();
  }

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        className="shrink-0 text-secondary hover:border-destructive/30 hover:bg-destructive/6 hover:text-destructive"
      >
        <Trash2 className="h-3.5 w-3.5" />
        {t.common.delete}
      </Button>

      <ConfirmDialog
        open={open}
        title={t.projects.deleteConfirmTitle}
        description={fmt(t.projects.deleteConfirmBody, { name: projectName })}
        confirmLabel={t.projects.deleteConfirm}
        busyLabel={t.common.deleting}
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}
