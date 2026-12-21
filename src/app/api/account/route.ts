import { NextResponse } from "next/server";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { createClient } from "@/server/supabase/server";
import { createAdminClient } from "@/server/supabase/admin";
import { lacksSecondFactor } from "@/server/supabase/assurance";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { captureError } from "@/shared/lib/observability";
import { recordSecurityEvent } from "@/server/security/security-events";
import { denied } from "@/server/security/security-log";
import { avatarStoragePath } from "@/features/settings/lib/avatar";
import { signedInRecently } from "@/features/auth/lib/fresh-sign-in";
import { collectStoragePaths, listObjectPaths, removeAllPaths } from "@/shared/lib/storage-cleanup";
import { requestT } from "@/server/i18n";
import type { Messages } from "@/shared/i18n/messages/de";

export const runtime = "nodejs";

type UserClient = Awaited<ReturnType<typeof createClient>>;
type AdminClient = ReturnType<typeof createAdminClient>;

/** A table whose rows point to storage objects of the account, and how its errors are named in the log. */
type ObjectSource = {
  table: "message_attachments" | "project_files";
  bucket: string;
  /** How an object is named in the error message, for example "project file". */
  label: string;
  partialEvent: string;
  failedEvent: string;
};

// Photos and files from chats (migration 0045) and the projects' files. One step per table: an error in one (for example a
// migration not yet applied) stops neither the other nor the deletion of the account.
const OBJECT_SOURCES: readonly ObjectSource[] = [
  {
    table: "message_attachments",
    bucket: "chat-attachments",
    label: "chat attachment",
    partialEvent: "account.attachment_cleanup_partial",
    failedEvent: "account.attachment_cleanup_failed",
  },
  {
    // project_files.user_id stands directly in the row: one query covers every project of the account.
    table: "project_files",
    bucket: "project-files",
    label: "project file",
    partialEvent: "account.storage_cleanup_partial",
    failedEvent: "account.storage_cleanup_failed",
  },
];

type CollectedObjects = { source: ObjectSource; paths: string[] }[];

/**
 * Reads the paths of the storage objects that the account's rows name, with the user's session, as long as the rows are still
 * there. After deletion the route additionally reads the folder itself (removeAccountObjects).
 * Page by page (collectStoragePaths), because PostgREST cuts an answer at 1000 rows and an account has any number: attachments up
 * to the storage quota (with only small text files far more than a thousand), project files as admin without project limit.
 * Sorted by `id` so two pages neither overlap nor skip a row. Never throws, an error on reading is reported.
 */
async function collectAccountObjects(supabase: UserClient, userId: string): Promise<CollectedObjects> {
  const collected: CollectedObjects = [];
  for (const source of OBJECT_SOURCES) {
    try {
      const paths = await collectStoragePaths((from, to) =>
        supabase.from(source.table).select("storage_path").eq("user_id", userId).order("id").range(from, to)
      );
      collected.push({ source, paths });
    } catch (err) {
      captureError(source.failedEvent, err, { userId });
    }
  }
  return collected;
}

/** Whether a path lies in the account's folder: its first segment is exactly the identifier ({userId}/{folder}/{file}). */
function inAccountFolder(path: string, userId: string): boolean {
  return path.split("/")[0] === userId;
}

/** The objects in the account's folder, read from the bucket itself; on a read error empty and reported. */
async function listAccountFolder(admin: AdminClient, source: ObjectSource, userId: string): Promise<string[]> {
  try {
    return await listObjectPaths((prefix, options) => admin.storage.from(source.bucket).list(prefix, options), userId);
  } catch (err) {
    captureError(source.failedEvent, err, { userId });
    return [];
  }
}

/**
 * Removes the account's objects and the avatar, only once the account is deleted. With the admin client: the session then belongs
 * to an account that no longer exists.
 * Everything in the account's folder is removed, also what no row names any more (after deleting a chat through the Data API, say,
 * which leaves the objects), plus the paths collected beforehand in case the folder can't be read. Only paths in the account's
 * folder: the admin client bypasses the bucket's RLS, which otherwise releases only the own folder, and the browser writes
 * `project_files` itself; that a row points only to an own object is checked on insert by a trigger (migration 0042) that the
 * deletion doesn't rely on. What lies outside stays and is reported only as a count, never with a path.
 * In batches that may fail individually (removeAllPaths): a leftover object is harmless (migration 0029), leaving all because one
 * oversized call failed is not. Never throws: what didn't go through is reported, the account stays deleted.
 */
async function removeAccountObjects(admin: AdminClient, userId: string, collected: CollectedObjects): Promise<void> {
  for (const source of OBJECT_SOURCES) {
    const rowPaths = collected.find((entry) => entry.source === source)?.paths ?? [];
    const own = rowPaths.filter((path) => inAccountFolder(path, userId));
    const foreign = rowPaths.length - own.length;
    if (foreign > 0) {
      captureError(
        "account.cleanup_foreign_path_skipped",
        new Error(`${foreign} ${source.label}(s) outside the account folder skipped`),
        { userId }
      );
    }
    const listed = await listAccountFolder(admin, source, userId);
    const paths = [...new Set([...own, ...listed])];
    if (paths.length === 0) continue;
    const { failed } = await removeAllPaths((batch) => admin.storage.from(source.bucket).remove(batch), paths);
    if (failed > 0) {
      captureError(source.partialEvent, new Error(`${failed} ${source.label}(s) could not be removed`), { userId });
    }
  }

  try {
    // Always the fixed path "{uid}/avatar" (migration 0027). Nothing can be uploaded there any more, old objects may exist; removing a
    // never-uploaded path has no consequence.
    await admin.storage.from("avatars").remove([avatarStoragePath(userId)]);
  } catch (err) {
    captureError("account.storage_cleanup_failed", err, { userId });
  }
}

// Permanently deletes the signed-in person's account. With the row in auth.users the profile and the rows of the tables with user
// data disappear through ON DELETE CASCADE. This completeness is promised by the privacy policy (clause 8 of /privacy), a promise
// under GDPR and revDSG: tests/guards/account-delete-cascade.test.ts reads from the migrations that every table with user_id
// cascades, and lists the exceptions with their reason.
// Storage objects don't cascade with a row (as when deleting a project, delete-project.tsx), the route clears them itself, in this order:
//   1. collect the paths while the rows are still readable;
//   2. delete the account; if that fails, everything stays as it was, rows and files;
//   3. only then read the account's folders in the buckets and remove everything in them, a step without a way back.
// The cleanup never stops the deletion: better a few orphaned objects (invisible, the script finds them) than an account that can't
// be deleted because of a storage disturbance.
export async function DELETE(req: Request) {
  // The language of the error messages: that of the app (cookie pp-locale).
  const m = requestT(req).t.api;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // The id comes from the verified session, never from client input.
  if (!user) {
    return denied("account", problem(401, m.accountNotSignedIn));
  }

  // Whoever has set up a second factor deletes the account only with proof (docs/SETUP.md, "Second factor").
  if (await lacksSecondFactor(supabase, user)) {
    return denied("account", problem(403, m.secondFactorRequired, { code: "aal2_required" }), { userId: user.id });
  }

  // The one irreversible action of the app requires a fresh sign-in (#132): a read-out cookie, an open computer or a shared device
  // would otherwise suffice to destroy all of a user's data (the session cookie is deliberately not httpOnly). Like the "New
  // password" page the check reads the JWT's AMR list; without a provable time the session counts as old. The dialog then sends to
  // signing in again (`code: "reauth_required"`).
  const { data: claims } = await supabase.auth.getClaims();
  if (!signedInRecently(claims?.claims.amr)) {
    return denied("account", problem(403, m.accountReauthRequired, { code: "reauth_required" }), { userId: user.id });
  }

  // Was the one route of the four that touch rateLimit (chat, projects,
  // settings/api-key) without any ceiling at all, a destructive one-shot
  // action doesn't need much headroom, this is only to blunt hammering the
  // endpoint with retries, not a real usage allowance. Admin exemption
  // mirrors the other three routes.
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("is_admin")
    .eq("id", user.id)
    .maybeSingle();
  // A read error is not "no admin": the route doesn't guess, it answers 503, and a new attempt costs nothing.
  if (profileError) {
    captureError("account.delete_profile_read_failed", profileError, { userId: user.id });
    return problem(503, m.accountDeleteFailed);
  }
  const limited = await enforceDeleteLimit(req, user.id, profile?.is_admin ?? false, m);
  if (limited) return limited;

  const objects = await collectAccountObjects(supabase, user.id);

  let admin: AdminClient;
  try {
    admin = createAdminClient();
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw error;
  } catch (err) {
    captureError("account.delete_failed", err, { userId: user.id });
    const message =
      err instanceof Error && err.message.includes("admin credentials")
        ? m.accountConfigIncomplete
        : m.accountDeleteFailed;
    return problem(500, message);
  }

  await recordSecurityEvent("account.deleted", user.id);

  await removeAccountObjects(admin, user.id, objects);

  // The user no longer exists, so just clear this browser's session cookies
  // locally, a global sign-out would round-trip to the auth server and fail.
  await supabase.auth.signOut({ scope: "local" });

  return NextResponse.json({ ok: true });
}

/** Hourly limit on deleting, admins exempt: the rejection as an answer, otherwise null. */
async function enforceDeleteLimit(req: Request, userId: string, isAdmin: boolean, m: Messages["api"]): Promise<Response | null> {
  if (isAdmin) return null;
  const rl = await rateLimit(rateLimitKey(req, "account-delete", userId), { limit: 5, windowMs: 60 * 60 * 1000 });
  return rl.allowed ? null : rateLimitedProblem(m.tooManyRequests, rl);
}
