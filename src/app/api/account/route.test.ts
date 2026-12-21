import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE } from "./route";

// The expected texts are the German ones: every request carries the cookie pp-locale=de, without it the API answers in English.

const getUser = vi.fn();
const getClaims = vi.fn();
const signOut = vi.fn();
const projectFilesRange = vi.fn();
const attachmentsRange = vi.fn();
const profileSelect = vi.fn();
// Removing through the admin client (the way after deletion) and through the user's session (must never happen).
const storageRemove = vi.fn();
const userStorageRemove = vi.fn();
// What the admin client's `list()` shows in a folder, page by page.
const storageList = vi.fn();
const createAdminClient = vi.fn();
const deleteUser = vi.fn();
const rateLimit = vi.fn();
const captureError = vi.fn();

vi.mock("@/server/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser, getClaims, signOut },
    from: (table: string) => {
      // Both tables are read page by page and sorted: select -> eq -> order -> range.
      if (table === "project_files")
        return {
          select: () => ({
            eq: () => ({
              order: (column: string) => ({
                range: (from: number, to: number) => projectFilesRange(from, to, column),
              }),
            }),
          }),
        };
      if (table === "message_attachments")
        return {
          select: () => ({
            eq: () => ({
              order: (column: string) => ({
                range: (from: number, to: number) => attachmentsRange(from, to, column),
              }),
            }),
          }),
        };
      if (table === "profiles")
        return { select: () => ({ eq: () => ({ maybeSingle: () => profileSelect() }) }) };
      throw new Error(`unexpected table ${table}`);
    },
    storage: { from: (bucket: string) => ({ remove: (paths: string[]) => userStorageRemove(bucket, paths) }) },
  })),
}));

vi.mock("@/server/supabase/admin", () => ({
  createAdminClient: (...args: unknown[]) => createAdminClient(...args),
}));

const adminClient = {
  auth: { admin: { deleteUser } },
  storage: {
    from: (bucket: string) => ({
      remove: (paths: string[]) => storageRemove(bucket, paths),
      list: (prefix: string, options: unknown) => storageList(bucket, prefix, options),
    }),
  },
};

const recordSecurityEvent = vi.fn();
vi.mock("@/server/security/security-events", () => ({
  recordSecurityEvent: (...a: unknown[]) => recordSecurityEvent(...a),
}));

vi.mock("@/server/security/rate-limit", () => ({
  rateLimit: (...args: unknown[]) => rateLimit(...args),
  rateLimitKey: () => "u:user-1",
}));

vi.mock("@/shared/lib/observability", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/observability")>()),
  captureError: (...args: unknown[]) => captureError(...args),
}));

function req() {
  return new Request("https://promptprinter.app/api/account", { method: "DELETE", headers: { cookie: "pp-locale=de" } });
}

/** An AMR entry of the password sign-in that is this many milliseconds ago. */
function signedInAgo(ms: number) {
  return { method: "password", timestamp: Math.floor((Date.now() - ms) / 1000) };
}

describe("DELETE /api/account", () => {
  beforeEach(() => {
    getUser.mockReset();
    getClaims.mockReset();
    signOut.mockReset();
    projectFilesRange.mockReset();
    attachmentsRange.mockReset();
    profileSelect.mockReset();
    storageRemove.mockReset();
    userStorageRemove.mockReset();
    storageList.mockReset().mockResolvedValue({ data: [], error: null });
    createAdminClient.mockReset();
    deleteUser.mockReset();
    rateLimit.mockReset();
    captureError.mockReset();
    getUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    // Default: just signed in (password, a minute ago). The cases with an old session override it.
    getClaims.mockResolvedValue({ data: { claims: { amr: [signedInAgo(60_000)] } }, error: null });
    projectFilesRange.mockResolvedValue({ data: [], error: null });
    attachmentsRange.mockResolvedValue({ data: [], error: null });
    profileSelect.mockResolvedValue({ data: { is_admin: false } });
    storageRemove.mockResolvedValue({ error: null });
    userStorageRemove.mockResolvedValue({ error: null });
    createAdminClient.mockReturnValue(adminClient);
    deleteUser.mockResolvedValue({ error: null });
    signOut.mockResolvedValue({ error: null });
    rateLimit.mockResolvedValue({ allowed: true, remaining: 4, resetAt: Date.now() + 1000 });
  });

  // #202: a read error is not "no admin", the route doesn't guess.
  it("löscht nichts und antwortet 503, wenn das Profil nicht gelesen werden kann", async () => {
    profileSelect.mockResolvedValue({ data: null, error: { message: "connection reset" } });
    const res = await DELETE(req());
    expect(res.status).toBe(503);
    expect(deleteUser).not.toHaveBeenCalled();
    expect(storageRemove).not.toHaveBeenCalled();
    expect(userStorageRemove).not.toHaveBeenCalled();
    expect(captureError).toHaveBeenCalled();
  });

  it("hält das Löschen fest, nachdem es gelungen ist, und nur die Kennung", async () => {
    const res = await DELETE(new Request("https://promptprinter.app/api/account", { method: "DELETE", headers: { cookie: "pp-locale=de" } }));
    expect(res.status).toBe(200);
    expect(recordSecurityEvent.mock.calls).toEqual([["account.deleted", "user-1"]]);
  });

  it("hält nichts fest, wenn das Löschen scheitert", async () => {
    deleteUser.mockResolvedValueOnce({ error: new Error("auth down") });
    const res = await DELETE(new Request("https://promptprinter.app/api/account", { method: "DELETE", headers: { cookie: "pp-locale=de" } }));
    expect(res.status).toBe(500);
    expect(recordSecurityEvent).not.toHaveBeenCalled();
    expect(captureError).toHaveBeenCalledWith("account.delete_failed", expect.any(Error), { userId: "user-1" });
  });

  // #380: deleting the account is the step that can fail, removing the files can't be repeated. If deletion fails, the account must
  // stay with all files.
  describe("erst das Konto, dann die Dateien", () => {
    beforeEach(() => {
      attachmentsRange.mockResolvedValue({ data: [{ storage_path: "user-1/conv-a/1.png" }], error: null });
      projectFilesRange.mockResolvedValue({ data: [{ storage_path: "user-1/proj-a/f.md" }], error: null });
    });

    it.each([
      ["einen Fehler meldet", () => deleteUser.mockResolvedValue({ error: new Error("auth down") })],
      ["wirft", () => deleteUser.mockRejectedValue(new Error("network"))],
      [
        "ohne Admin-Zugang nicht beginnt",
        () =>
          createAdminClient.mockImplementation(() => {
            throw new Error("Missing Supabase admin credentials.");
          }),
      ],
    ])("entfernt keine Datei, wenn das Löschen %s", async (_case, arrange) => {
      arrange();

      const res = await DELETE(req());

      expect(res.status).toBe(500);
      expect(storageRemove).not.toHaveBeenCalled();
      expect(userStorageRemove).not.toHaveBeenCalled();
    });

    it("liest die Pfade vor dem Löschen (danach sind die Zeilen weg) und entfernt die Dateien erst danach", async () => {
      const res = await DELETE(req());

      expect(res.status).toBe(200);
      const deletedAt = deleteUser.mock.invocationCallOrder[0];
      expect(attachmentsRange.mock.invocationCallOrder[0]).toBeLessThan(deletedAt);
      expect(projectFilesRange.mock.invocationCallOrder[0]).toBeLessThan(deletedAt);
      expect(storageRemove.mock.invocationCallOrder.length).toBe(3);
      for (const removedAt of storageRemove.mock.invocationCallOrder) expect(removedAt).toBeGreaterThan(deletedAt);
    });

    it("entfernt mit dem Admin-Client, nicht mit der Sitzung eines Kontos, das es nicht mehr gibt", async () => {
      await DELETE(req());

      expect(storageRemove).toHaveBeenCalledWith("chat-attachments", ["user-1/conv-a/1.png"]);
      expect(storageRemove).toHaveBeenCalledWith("project-files", ["user-1/proj-a/f.md"]);
      expect(storageRemove).toHaveBeenCalledWith("avatars", ["user-1/avatar"]);
      expect(userStorageRemove).not.toHaveBeenCalled();
    });

    it("hält das Löschen fest, auch wenn danach kein Stapel durchgeht", async () => {
      storageRemove.mockRejectedValue(new Error("storage down"));

      const res = await DELETE(req());

      expect(res.status).toBe(200);
      expect(recordSecurityEvent.mock.calls).toEqual([["account.deleted", "user-1"]]);
      expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    });
  });

  // The admin client bypasses the bucket's RLS, which otherwise releases only the own folder. A row that points to a foreign path
  // must not hit a foreign object when the own account is deleted.
  describe("nur Pfade im Ordner des Kontos", () => {
    it.each([
      ["project_files", "project-files", "project file", projectFilesRange],
      ["message_attachments", "chat-attachments", "chat attachment", attachmentsRange],
    ])("entfernt aus %s nur Pfade unter user-1/ und nennt fremde nicht", async (_table, bucket, label, range) => {
      range.mockResolvedValue({
        data: [
          { storage_path: "user-1/p/own.md" },
          { storage_path: "user-2/p/foreign.md" },
          { storage_path: "user-10/p/prefix.md" },
          { storage_path: "/user-1/p/slash.md" },
        ],
        error: null,
      });

      const res = await DELETE(req());

      expect(res.status).toBe(200);
      const removed = storageRemove.mock.calls.filter(([b]) => b === bucket).flatMap(([, paths]) => paths as string[]);
      expect(removed).toEqual(["user-1/p/own.md"]);
      expect(captureError).toHaveBeenCalledWith(
        "account.cleanup_foreign_path_skipped",
        expect.objectContaining({ message: `3 ${label}(s) outside the account folder skipped` }),
        { userId: "user-1" }
      );
      const reported = captureError.mock.calls
        .map(([event, err, context]) => `${event} ${err instanceof Error ? err.message : String(err)} ${JSON.stringify(context)}`)
        .join("\n");
      expect(reported).not.toMatch(/user-2\/|user-10\/|foreign\.md|prefix\.md|slash\.md/);
    });
  });

  it("verlangt mit eingerichtetem Faktor den Nachweis, auch bei frischer Anmeldung, und löscht sonst nichts", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "user-1", factors: [{ status: "verified" }] } } });
    getClaims.mockResolvedValue({
      data: { claims: { aal: "aal1", amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) }] } },
    });
    const res = await DELETE(new Request("https://promptprinter.app/api/account", { method: "DELETE", headers: { cookie: "pp-locale=de" } }));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("aal2_required");
    expect(deleteUser).not.toHaveBeenCalled();
    expect(storageRemove).not.toHaveBeenCalled();
    expect(userStorageRemove).not.toHaveBeenCalled();
  });

  it("löscht mit eingerichtetem Faktor nach dem Nachweis", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "user-1", factors: [{ status: "verified" }] } } });
    getClaims.mockResolvedValue({
      data: { claims: { aal: "aal2", amr: [{ method: "totp", timestamp: Math.floor(Date.now() / 1000) }] } },
    });
    const res = await DELETE(new Request("https://promptprinter.app/api/account", { method: "DELETE", headers: { cookie: "pp-locale=de" } }));
    expect(res.status).toBe(200);
    expect(deleteUser).toHaveBeenCalledWith("user-1");
  });

  it("requires authentication", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    const res = await DELETE(req());
    expect(res.status).toBe(401);
    // Problem format like every other route (#142): `detail`, not `error`.
    expect(res.headers.get("content-type")).toBe("application/problem+json");
    const json = await res.json();
    expect(json.detail).toBeTruthy();
    expect(json.error).toBeUndefined();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  // #132: the irreversible action requires a fresh sign-in. What is tested is what does NOT go through: a stolen cookie of an old
  // session must delete nothing, not even parts.
  describe("frische Anmeldung", () => {
    const nothingTouched = () => {
      expect(deleteUser).not.toHaveBeenCalled();
      expect(storageRemove).not.toHaveBeenCalled();
      expect(userStorageRemove).not.toHaveBeenCalled();
      expect(signOut).not.toHaveBeenCalled();
    };

    it("weist eine Sitzung ab, deren Anmeldung Stunden her ist, mit einem Code, den der Dialog versteht", async () => {
      getClaims.mockResolvedValue({
        data: { claims: { amr: [signedInAgo(3 * 3600 * 1000)] } },
        error: null,
      });
      const res = await DELETE(req());
      expect(res.status).toBe(403);
      expect(res.headers.get("content-type")).toBe("application/problem+json");
      const json = await res.json();
      expect(json.code).toBe("reauth_required");
      expect(json.detail).toBeTruthy();
      nothingTouched();
    });

    it("eine Erneuerung des Tokens macht eine alte Sitzung nicht frisch", async () => {
      getClaims.mockResolvedValue({
        data: {
          claims: {
            amr: [signedInAgo(3 * 3600 * 1000), { method: "token_refresh", timestamp: Math.floor(Date.now() / 1000) }],
          },
        },
        error: null,
      });
      const res = await DELETE(req());
      expect(res.status).toBe(403);
      nothingTouched();
    });

    it("weist ab, wenn der Zeitpunkt nicht belegbar ist (keine Claims, kein amr, Textform)", async () => {
      for (const result of [
        { data: null, error: { message: "no claims" } },
        { data: { claims: {} }, error: null },
        { data: { claims: { amr: ["password"] } }, error: null },
      ]) {
        getClaims.mockResolvedValue(result);
        const res = await DELETE(req());
        expect(res.status).toBe(403);
      }
      nothingTouched();
    });

    it("prüft die Anmeldung vor dem Ratenlimit und vor jedem Aufräumen", async () => {
      getClaims.mockResolvedValue({ data: { claims: { amr: [signedInAgo(3 * 3600 * 1000)] } }, error: null });
      await DELETE(req());
      expect(rateLimit).not.toHaveBeenCalled();
      expect(projectFilesRange).not.toHaveBeenCalled();
      expect(attachmentsRange).not.toHaveBeenCalled();
    });

    it("löscht nach einer Anmeldung vor ein paar Minuten", async () => {
      getClaims.mockResolvedValue({ data: { claims: { amr: [signedInAgo(5 * 60 * 1000)] } }, error: null });
      const res = await DELETE(req());
      expect(res.status).toBe(200);
      expect(deleteUser).toHaveBeenCalledWith("user-1");
    });

    it("auch für Admin-Konten (sie sind nur vom Ratenlimit ausgenommen)", async () => {
      profileSelect.mockResolvedValue({ data: { is_admin: true } });
      getClaims.mockResolvedValue({ data: { claims: { amr: [signedInAgo(3 * 3600 * 1000)] } }, error: null });
      const res = await DELETE(req());
      expect(res.status).toBe(403);
      nothingTouched();
    });
  });

  it("rejects once the hourly rate limit is exceeded", async () => {
    rateLimit.mockResolvedValue({ allowed: false, remaining: 0, resetAt: Date.now() + 1000 });
    const res = await DELETE(req());
    expect(res.status).toBe(429);
    const json = await res.json();
    expect(json.detail).toBeTruthy();
    expect(json.retryAfter).toBe(1);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("skips the rate limit entirely for admin accounts", async () => {
    profileSelect.mockResolvedValue({ data: { is_admin: true } });
    rateLimit.mockResolvedValue({ allowed: false, remaining: 0, resetAt: Date.now() + 1000 });
    const res = await DELETE(req());
    expect(rateLimit).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
  });

  it("removes every attached project file and the avatar after deleting the account", async () => {
    projectFilesRange.mockResolvedValue({
      data: [{ storage_path: "user-1/proj-a/file1.md" }, { storage_path: "user-1/proj-b/file2.txt" }],
      error: null,
    });

    const res = await DELETE(req());

    expect(storageRemove).toHaveBeenCalledWith("project-files", [
      "user-1/proj-a/file1.md",
      "user-1/proj-b/file2.txt",
    ]);
    expect(storageRemove).toHaveBeenCalledWith("avatars", ["user-1/avatar"]);
    expect(deleteUser).toHaveBeenCalledWith("user-1");
    expect(res.status).toBe(200);
  });

  it("skips the project-files removal call when there are no files", async () => {
    projectFilesRange.mockResolvedValue({ data: [], error: null });
    await DELETE(req());
    expect(storageRemove).not.toHaveBeenCalledWith("project-files", expect.anything());
    // The avatar path is always attempted, removing a never-uploaded path is a no-op.
    expect(storageRemove).toHaveBeenCalledWith("avatars", ["user-1/avatar"]);
  });

  // #131: PostgREST cuts an answer at 1000 rows. The project files were read without pages, an account with more than 1000 rows
  // (admin without project limit, 20 files per project) left the rest behind as orphans in the bucket, although the privacy policy
  // (clause 8) promises that everything disappears on deletion.
  describe("project files past the first page (#131)", () => {
    const page = (n: number, prefix: string) =>
      Array.from({ length: n }, (_, i) => ({ storage_path: `user-1/p/${prefix}${i}.md` }));
    const removedFromProjectFiles = () =>
      storageRemove.mock.calls
        .filter(([bucket]) => bucket === "project-files")
        .flatMap(([, paths]) => paths as string[]);

    it("reads past the first page, so a large account is not left half cleaned", async () => {
      projectFilesRange
        .mockResolvedValueOnce({ data: page(1000, "a"), error: null })
        .mockResolvedValueOnce({ data: page(3, "b"), error: null });

      const res = await DELETE(req());

      expect(projectFilesRange).toHaveBeenNthCalledWith(1, 0, 999, "id");
      expect(projectFilesRange).toHaveBeenNthCalledWith(2, 1000, 1999, "id");
      const removed = removedFromProjectFiles();
      expect(removed).toHaveLength(1003);
      expect(new Set(removed).size).toBe(1003);
      expect(deleteUser).toHaveBeenCalledWith("user-1");
      expect(res.status).toBe(200);
    });

    it("asks for another page after exactly 1000 rows, and stops at the empty one", async () => {
      projectFilesRange
        .mockResolvedValueOnce({ data: page(1000, "a"), error: null })
        .mockResolvedValueOnce({ data: [], error: null });

      await DELETE(req());

      expect(projectFilesRange).toHaveBeenCalledTimes(2);
      expect(removedFromProjectFiles()).toHaveLength(1000);
    });

    it("reads every page in a stable order, for both tables", async () => {
      await DELETE(req());
      expect(projectFilesRange).toHaveBeenCalledWith(0, 999, "id");
      expect(attachmentsRange).toHaveBeenCalledWith(0, 999, "id");
    });

    // The avatar and the deletion of the account don't hang on the project files query.
    it("still removes the avatar and deletes the account when the project file lookup fails", async () => {
      projectFilesRange.mockResolvedValue({ data: null, error: new Error("permission denied") });

      const res = await DELETE(req());

      expect(captureError).toHaveBeenCalledWith(
        "account.storage_cleanup_failed",
        expect.any(Error),
        { userId: "user-1" }
      );
      expect(storageRemove).toHaveBeenCalledWith("avatars", ["user-1/avatar"]);
      expect(deleteUser).toHaveBeenCalledWith("user-1");
      expect(res.status).toBe(200);
    });

    it("reports the number of files in batches that could not be removed", async () => {
      projectFilesRange.mockResolvedValue({ data: page(3, "c"), error: null });
      storageRemove.mockImplementation(async (bucket: string) =>
        bucket === "project-files" ? { error: { message: "boom" } } : { error: null }
      );

      const res = await DELETE(req());

      expect(captureError).toHaveBeenCalledWith(
        "account.storage_cleanup_partial",
        expect.objectContaining({ message: "3 project file(s) could not be removed" }),
        { userId: "user-1" }
      );
      expect(res.status).toBe(200);
    });
  });

  // #377: the browser may delete chats and messages through the Data API, their files then stay without a row. Deleting the account
  // therefore clears the whole folder in both buckets.
  describe("der ganze Ordner des Kontos", () => {
    type Entry = { name: string; id: string | null };
    const folder = (name: string): Entry => ({ name, id: null });
    const file = (name: string): Entry => ({ name, id: `id-${name}` });
    /** A bucket as a tree: folder → entries. `list()` delivers one level, in pages. */
    function tree(buckets: Record<string, Record<string, Entry[]>>) {
      storageList.mockImplementation(async (bucket: string, prefix: string, options: { limit: number; offset: number }) => ({
        data: (buckets[bucket]?.[prefix] ?? []).slice(options.offset, options.offset + options.limit),
        error: null,
      }));
    }
    const removed = (bucket: string) =>
      storageRemove.mock.calls.filter(([b]) => b === bucket).flatMap(([, paths]) => paths as string[]);

    it("entfernt auch Dateien ohne Zeile, in Unterordnern, nach dem Löschen", async () => {
      tree({
        "chat-attachments": { "user-1": [folder("conv-a")], "user-1/conv-a": [file("1.png"), file("2.txt")] },
        "project-files": { "user-1": [folder("proj-a")], "user-1/proj-a": [file("f.md")] },
      });
      attachmentsRange.mockResolvedValue({ data: [{ storage_path: "user-1/conv-a/1.png" }], error: null });

      const res = await DELETE(req());

      expect(res.status).toBe(200);
      // Every file once, also the one that additionally stands in a row.
      expect(removed("chat-attachments")).toEqual(["user-1/conv-a/1.png", "user-1/conv-a/2.txt"]);
      expect(removed("project-files")).toEqual(["user-1/proj-a/f.md"]);
      const deletedAt = deleteUser.mock.invocationCallOrder[0];
      for (const listedAt of storageList.mock.invocationCallOrder) expect(listedAt).toBeGreaterThan(deletedAt);
      for (const [, prefix] of storageList.mock.calls) expect(String(prefix).split("/")[0]).toBe("user-1");
    });

    it("liest Ordner mit mehr als 100 Einträgen Seite für Seite", async () => {
      tree({
        "chat-attachments": {
          "user-1": [folder("c")],
          "user-1/c": Array.from({ length: 150 }, (_, i) => file(`${i}.txt`)),
        },
      });

      await DELETE(req());

      expect(new Set(removed("chat-attachments")).size).toBe(150);
    });

    it("entfernt die Pfade aus den Zeilen und meldet es, wenn sich der Ordner nicht lesen lässt", async () => {
      storageList.mockImplementation(async (bucket: string) =>
        bucket === "chat-attachments" ? { data: null, error: new Error("storage down") } : { data: [], error: null }
      );
      attachmentsRange.mockResolvedValue({ data: [{ storage_path: "user-1/conv-a/1.png" }], error: null });

      const res = await DELETE(req());

      expect(res.status).toBe(200);
      expect(removed("chat-attachments")).toEqual(["user-1/conv-a/1.png"]);
      expect(captureError).toHaveBeenCalledWith("account.attachment_cleanup_failed", expect.any(Error), { userId: "user-1" });
    });

    it("liest und entfernt nichts, wenn das Löschen des Kontos scheitert", async () => {
      deleteUser.mockResolvedValue({ error: new Error("auth down") });
      await DELETE(req());
      expect(storageList).not.toHaveBeenCalled();
      expect(storageRemove).not.toHaveBeenCalled();
    });
  });

  describe("chat attachments (migration 0045)", () => {
    it("removes the objects of every attachment after deleting the account", async () => {
      attachmentsRange.mockResolvedValue({
        data: [{ storage_path: "user-1/conv-a/1.png" }, { storage_path: "user-1/conv-b/2.txt" }],
        error: null,
      });

      const res = await DELETE(req());

      expect(storageRemove).toHaveBeenCalledWith("chat-attachments", [
        "user-1/conv-a/1.png",
        "user-1/conv-b/2.txt",
      ]);
      expect(deleteUser).toHaveBeenCalledWith("user-1");
      expect(res.status).toBe(200);
    });

    it("reads past the first page, so a large account is not left half cleaned", async () => {
      const page = (n: number, prefix: string) =>
        Array.from({ length: n }, (_, i) => ({ storage_path: `user-1/c/${prefix}${i}.txt` }));
      attachmentsRange
        .mockResolvedValueOnce({ data: page(1000, "a"), error: null })
        .mockResolvedValueOnce({ data: page(3, "b"), error: null });

      await DELETE(req());

      expect(attachmentsRange).toHaveBeenNthCalledWith(1, 0, 999, "id");
      expect(attachmentsRange).toHaveBeenNthCalledWith(2, 1000, 1999, "id");
      const removed = storageRemove.mock.calls
        .filter(([bucket]) => bucket === "chat-attachments")
        .flatMap(([, paths]) => paths as string[]);
      expect(removed).toHaveLength(1003);
    });

    it("makes no removal call when there are no attachments", async () => {
      await DELETE(req());
      expect(storageRemove).not.toHaveBeenCalledWith("chat-attachments", expect.anything());
    });

    // A missing table (migration not yet applied) must stop neither the project files nor the deletion of the account.
    it("still removes project files and deletes the account when the attachment lookup fails", async () => {
      attachmentsRange.mockResolvedValue({ data: null, error: new Error("relation does not exist") });
      projectFilesRange.mockResolvedValue({ data: [{ storage_path: "user-1/p/f.md" }], error: null });

      const res = await DELETE(req());

      expect(captureError).toHaveBeenCalledWith(
        "account.attachment_cleanup_failed",
        expect.any(Error),
        { userId: "user-1" }
      );
      expect(storageRemove).toHaveBeenCalledWith("project-files", ["user-1/p/f.md"]);
      expect(deleteUser).toHaveBeenCalledWith("user-1");
      expect(res.status).toBe(200);
    });
  });

  it("still deletes the account when storage cleanup throws", async () => {
    storageRemove.mockRejectedValue(new Error("storage down"));
    const res = await DELETE(req());
    expect(deleteUser).toHaveBeenCalledWith("user-1");
    expect(res.status).toBe(200);
  });

  it("reports a clear error when the service-role key is missing", async () => {
    deleteUser.mockResolvedValue({ error: new Error("admin credentials missing") });
    const res = await DELETE(req());
    expect(res.status).toBe(500);
    expect(captureError).toHaveBeenCalledWith("account.delete_failed", expect.any(Error), expect.objectContaining({ userId: expect.any(String) }));
    const json = await res.json();
    expect(json.detail).toContain("Service-Role-Key");
  });

  it("signs out locally after a successful deletion", async () => {
    await DELETE(req());
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});
