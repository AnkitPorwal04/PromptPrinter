import { randomBytes, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ACCOUNT_CEILINGS, PLAN_LIMITS } from "../src/shared/lib/plans";
import { localSupabase } from "./support/env";
import { adminClient, createAccount, expect, makeAdmin, removeAccount, test, type Account } from "./support/fixtures";

// The per-account limits and the owner check, on the path the routes don't see: PostgREST and storage with a user's JWT and the
// public anon key, so as `authenticated`. The admin client may fill up, the same triggers apply to it, but counting runs only once per statement.

const MIB = 1024 * 1024;

/** The client every signed-in visitor can build from the browser console. */
async function asUser(account: Account): Promise<SupabaseClient> {
  const { url, anonKey } = localSupabase();
  const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await client.auth.signInWithPassword({ email: account.email, password: account.password });
  if (error) throw new Error(`E2E: Anmelden fehlgeschlagen: ${error.message}`);
  return client;
}

/** Inserts `total` rows in blocks, an error aborts the test. */
async function seed(table: string, total: number, row: (i: number) => Record<string, unknown>): Promise<void> {
  const admin = adminClient();
  for (let start = 0; start < total; start += 5000) {
    const rows = Array.from({ length: Math.min(5000, total - start) }, (_, i) => row(start + i));
    const { error } = await admin.from(table).insert(rows);
    if (error) throw new Error(`E2E: ${table} auffüllen: ${error.message}`);
  }
}

async function createProject(client: SupabaseClient, account: Account, name: string): Promise<string> {
  const { data, error } = await client.from("projects").insert({ user_id: account.id, name }).select("id").single();
  if (error || !data) throw new Error(`E2E: Projekt anlegen: ${error?.message}`);
  return data.id as string;
}

async function createChat(client: SupabaseClient, account: Account, projectId: string | null = null): Promise<string> {
  const { data, error } = await client
    .from("conversations")
    .insert({ user_id: account.id, title: "Chat", project_id: projectId })
    .select("id")
    .single();
  if (error || !data) throw new Error(`E2E: Chat anlegen: ${error?.message}`);
  return data.id as string;
}

/** Repeats the insert until the database refuses, and returns the message. */
async function untilRefused(
  attempts: number,
  insert: () => PromiseLike<{ error: { message: string } | null }>
): Promise<string | undefined> {
  for (let i = 0; i <= attempts; i += 1) {
    const { error } = await insert();
    if (error) return error.message;
  }
  return undefined;
}

/** Objects don't cascade with the account, they go beforehand through the storage API. */
async function removeObjects(account: Account, projectIds: string[]): Promise<void> {
  const bucket = adminClient().storage.from("project-files");
  for (const projectId of projectIds) {
    const { data } = await bucket.list(`${account.id}/${projectId}`, { limit: 1000 });
    if (data?.length) await bucket.remove(data.map((f) => `${account.id}/${projectId}/${f.name}`));
  }
}

test.describe("Projekt-Grenze", () => {
  test("zehn parallele Einfügungen ergeben höchstens die Grenze", async ({ account }) => {
    const client = await asUser(account);
    const cap = PLAN_LIMITS.free.projects;

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => client.from("projects").insert({ user_id: account.id, name: `P${i}` }))
    );

    expect(results.filter((r) => !r.error)).toHaveLength(cap);
    for (const refused of results.filter((r) => r.error)) {
      expect(refused.error?.message).toContain("Projekt-Limit");
    }
    const { count } = await adminClient()
      .from("projects")
      .select("id", { count: "exact", head: true })
      .eq("user_id", account.id);
    expect(count).toBe(cap);
  });

  test("ein Befehl mit vielen Zeilen kommt nicht durch, und ein Admin hat keine Grenze", async ({ account }) => {
    const client = await asUser(account);
    const tooMany = Array.from({ length: PLAN_LIMITS.free.projects + 1 }, (_, i) => ({
      user_id: account.id,
      name: `P${i}`,
    }));

    expect((await client.from("projects").insert(tooMany)).error?.message).toContain("Projekt-Limit");

    await makeAdmin(account);
    expect((await client.from("projects").insert(tooMany)).error).toBeNull();
  });

  test("ein Konto über der Grenze behält alles und kann nur nicht neu anlegen", async ({ account }) => {
    const client = await asUser(account);
    await makeAdmin(account);
    const ids = await Promise.all(
      Array.from({ length: PLAN_LIMITS.free.projects + 2 }, (_, i) => createProject(client, account, `P${i}`))
    );
    const { error: noLongerAdmin } = await adminClient().from("profiles").update({ is_admin: false }).eq("id", account.id);
    expect(noLongerAdmin).toBeNull();

    expect((await client.from("projects").update({ name: "Neu" }).eq("id", ids[0])).error).toBeNull();
    expect((await client.from("projects").select("id")).data).toHaveLength(ids.length);
    expect((await client.from("projects").insert({ user_id: account.id, name: "X" })).error?.message).toContain(
      "Projekt-Limit"
    );

    // Below the limit it works again.
    for (const id of ids.slice(0, 3)) {
      expect((await client.from("projects").delete().eq("id", id)).error).toBeNull();
    }
    expect((await client.from("projects").insert({ user_id: account.id, name: "X" })).error).toBeNull();
  });
});

test.describe("Eigentümer der Elternzeile", () => {
  test("eine eigene Zeile zeigt nie auf ein fremdes Projekt oder einen fremden Chat", async ({ account }) => {
    const victim = await createAccount("opfer");
    const attacker = await asUser(account);
    const owner = await asUser(victim);
    const victimProject = await createProject(owner, victim, "Fremd");
    const victimChat = await createChat(owner, victim, victimProject);
    const ownProject = await createProject(attacker, account, "Eigen");
    const ownChat = await createChat(attacker, account);

    // A real own object: otherwise the file trigger would already refuse, not the policy.
    const path = `${account.id}/${ownProject}/notizen.md`;
    const upload = await attacker.storage.from("project-files").upload(path, "# Notizen", { contentType: "text/plain" });
    expect(upload.error).toBeNull();
    const fileRow = { user_id: account.id, name: "notizen.md", storage_path: path, size_bytes: 9 };

    try {
      const refused = [
        await attacker.from("conversations").insert({ user_id: account.id, title: "Q", project_id: victimProject }),
        await attacker.from("conversations").update({ project_id: victimProject }).eq("id", ownChat),
        await attacker
          .from("messages")
          .insert({ conversation_id: victimChat, user_id: account.id, role: "user", content: "Q" }),
        await attacker.from("project_files").insert({ ...fileRow, project_id: victimProject }),
      ];
      for (const result of refused) {
        expect(result.error?.code, JSON.stringify(result.error)).toBe("42501");
      }

      // The own ways stay open: chat in the project, move chat, message, file.
      expect((await attacker.from("conversations").update({ project_id: ownProject }).eq("id", ownChat)).error).toBeNull();
      expect((await attacker.from("conversations").update({ project_id: null }).eq("id", ownChat)).error).toBeNull();
      await createChat(attacker, account, ownProject);
      expect(
        (await attacker.from("messages").insert({ conversation_id: ownChat, user_id: account.id, role: "user", content: "A" }))
          .error
      ).toBeNull();
      expect((await attacker.from("project_files").insert({ ...fileRow, project_id: ownProject })).error).toBeNull();

      const { count } = await adminClient()
        .from("conversations")
        .select("id", { count: "exact", head: true })
        .eq("project_id", victimProject);
      expect(count).toBe(1);
    } finally {
      await removeObjects(account, [ownProject]);
      await removeAccount(victim.id);
    }
  });
});

// The row of a project file is written by the browser, and its name goes into every turn of the project chat (0064, #378).
test("Projektdateien: ein überlanger Name oder Typ wird abgelehnt", async ({ account }) => {
  const client = await asUser(account);
  const project = await createProject(client, account, "Lang");
  const path = `${account.id}/${project}/notizen.md`;
  const upload = await client.storage.from("project-files").upload(path, "# Notizen", { contentType: "text/plain" });
  expect(upload.error).toBeNull();
  const row = { project_id: project, user_id: account.id, name: "notizen.md", storage_path: path, size_bytes: 9 };
  try {
    const longName = await client.from("project_files").insert({ ...row, name: `${"n".repeat(297)}.md` });
    expect(longName.error?.code, JSON.stringify(longName.error)).toBe("23514");
    const longType = await client.from("project_files").insert({ ...row, mime: "x".repeat(256) });
    expect(longType.error?.code, JSON.stringify(longType.error)).toBe("23514");
    expect((await client.from("project_files").insert(row)).error).toBeNull();
  } finally {
    await removeObjects(account, [project]);
  }
});

// If the quota counted rows, deleting a chat through the Data API would free it (0063, #377).
test("Anhänge: das Kontingent zählt die eigenen Dateien, auch ohne Zeile", async ({ account }) => {
  const client = await asUser(account);
  const other = await createAccount("anhang-fremd");
  const admin = adminClient();
  const bucket = admin.storage.from("chat-attachments");
  const chat = await createChat(client, account);
  const message = await client
    .from("messages")
    .insert({ conversation_id: chat, user_id: account.id, role: "user", content: "Mit Datei" })
    .select("id")
    .single();
  expect(message.error).toBeNull();
  const path = `${account.id}/${chat}/${randomUUID()}.txt`;
  const foreign = `${other.id}/fremd/${randomUUID()}.txt`;
  const used = async () => (await client.rpc("attachment_bytes_used")).data;
  try {
    for (const [target, size] of [[path, 1000], [foreign, 500]] as const) {
      const { error } = await bucket.upload(target, "x".repeat(size), { contentType: "text/plain" });
      expect(error).toBeNull();
    }
    const row = await admin.from("message_attachments").insert({
      user_id: account.id,
      conversation_id: chat,
      message_id: message.data!.id,
      name: "a.txt",
      kind: "text",
      media_type: "text/plain",
      size_bytes: 1000,
      storage_path: path,
    });
    expect(row.error).toBeNull();
    expect(await used()).toBe(1000);

    expect((await client.from("conversations").delete().eq("id", chat)).error).toBeNull();
    const rows = await admin.from("message_attachments").select("id").eq("user_id", account.id);
    expect(rows.data).toEqual([]);
    expect(await used()).toBe(1000);

    // If the account removes the file itself, the space is free.
    expect((await client.storage.from("chat-attachments").remove([path])).error).toBeNull();
    expect(await used()).toBe(0);
  } finally {
    await bucket.remove([path, foreign]);
    await removeAccount(other.id);
  }
});

// Which rights the browser has is spelled out by the migrations per table (0065, #379): a forbidden statement fails on the rights (42501), not only on a policy.
test.describe("Rechte der Data API", () => {
  test("was nur der Server schreibt, kann der Browser nicht schreiben", async ({ account }) => {
    const client = await asUser(account);
    const id = randomUUID();
    const refused = {
      "project_brains anlegen": await client.from("project_brains").insert({ project_id: id, user_id: account.id }),
      "project_brains ändern": await client.from("project_brains").update({ status: "ready" }).eq("project_id", id),
      "project_files ändern": await client.from("project_files").update({ name: "x.md" }).eq("id", id),
      "saved_prompts umhängen": await client.from("saved_prompts").update({ project_id: id }).eq("id", id),
      "messages ändern": await client.from("messages").update({ content: "x" }).eq("id", id),
      "message_attachments anlegen": await client.from("message_attachments").insert({
        user_id: account.id,
        conversation_id: id,
        message_id: id,
        name: "a.txt",
        kind: "text",
        media_type: "text/plain",
        size_bytes: 1,
        storage_path: `${account.id}/a.txt`,
      }),
      "user_api_keys anlegen": await client
        .from("user_api_keys")
        .insert({ user_id: account.id, provider: "openai", encrypted_key: "egal" }),
      "profiles.plan ändern": await client.from("profiles").update({ plan: "pro" }).eq("id", account.id),
    };
    for (const [what, result] of Object.entries(refused)) {
      expect(result.error?.code, `${what}: ${JSON.stringify(result.error)}`).toBe("42501");
    }
  });

  test("ohne Anmeldung ist keine Tabelle lesbar", async () => {
    const { url, anonKey } = localSupabase();
    const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    for (const table of ["profiles", "projects", "conversations", "messages", "saved_prompts", "project_files"]) {
      const { error } = await anon.from(table).select("*").limit(1);
      expect(error?.code, table).toBe("42501");
    }
  });
});

test.describe("Obergrenzen je Konto", () => {
  test.setTimeout(240_000);

  test("Chats: an der Grenze ist Schluss, Löschen macht wieder Platz", async ({ account }) => {
    const client = await asUser(account);
    await seed("conversations", ACCOUNT_CEILINGS.conversations.rows, () => ({ user_id: account.id, title: "S" }));

    const refused = await client.from("conversations").insert({ user_id: account.id, title: "Zuviel" });
    expect(refused.error?.message).toContain("Obergrenze");

    const { data } = await client.from("conversations").select("id").limit(1).single();
    expect((await client.from("conversations").delete().eq("id", data?.id)).error).toBeNull();
    expect((await client.from("conversations").insert({ user_id: account.id, title: "Passt" })).error).toBeNull();
  });

  test("Nachrichten: Zeilen", async ({ account }) => {
    const client = await asUser(account);
    const chat = await createChat(client, account);
    await seed("messages", ACCOUNT_CEILINGS.messages.rows, () => ({
      conversation_id: chat,
      user_id: account.id,
      role: "user",
      content: "S",
    }));

    const refused = await client
      .from("messages")
      .insert({ conversation_id: chat, user_id: account.id, role: "user", content: "Zuviel" });
    expect(refused.error?.message).toContain("Obergrenze");
  });

  test("Nachrichten: Bytes, weit vor der Zeilengrenze", async ({ account }) => {
    const client = await asUser(account);
    const chat = await createChat(client, account);
    // Randomness can hardly be compressed, the same text in many rows counts per row anyway.
    const content = randomBytes(30_000).toString("base64");
    const admin = adminClient();

    let rows = 0;
    let refusal: string | undefined;
    while (!refusal && rows < 4000) {
      const batch = Array.from({ length: 100 }, () => ({
        conversation_id: chat,
        user_id: account.id,
        role: "user",
        content,
      }));
      const { error } = await admin.from("messages").insert(batch);
      if (error) refusal = error.message;
      else rows += batch.length;
    }

    expect(refusal).toContain("Obergrenze");
    expect(rows * content.length).toBeGreaterThan(0.9 * ACCOUNT_CEILINGS.messages.bytes);
    expect(rows).toBeLessThan(ACCOUNT_CEILINGS.messages.rows);

    // The refused block is rolled back, so up to the limit there is still room: the user fills it row by row.
    const refused = await untilRefused(100, () =>
      client.from("messages").insert({ conversation_id: chat, user_id: account.id, role: "user", content })
    );
    expect(refused).toContain("Obergrenze");
  });

  test("gespeicherte Prompts: Zeilen und Bytes", async ({ account }) => {
    const client = await asUser(account);
    await seed("saved_prompts", ACCOUNT_CEILINGS.savedPrompts.rows, () => ({ user_id: account.id, outputs: {} }));

    const refused = await client.from("saved_prompts").insert({ user_id: account.id, outputs: {} });
    expect(refused.error?.message).toContain("Obergrenze");

    // Make room in the rows, then up to the byte budget.
    expect((await adminClient().from("saved_prompts").delete().eq("user_id", account.id)).error).toBeNull();
    const text = randomBytes(140_000).toString("base64");
    let rows = 0;
    let refusal: string | undefined;
    while (!refusal && rows < 400) {
      const { error } = await adminClient()
        .from("saved_prompts")
        .insert(Array.from({ length: 10 }, () => ({ user_id: account.id, outputs: { text } })));
      if (error) refusal = error.message;
      else rows += 10;
    }
    expect(refusal).toContain("Obergrenze");
    expect(rows).toBeLessThan(ACCOUNT_CEILINGS.savedPrompts.rows);

    const refusedByUser = await untilRefused(10, () =>
      client.from("saved_prompts").insert({ user_id: account.id, outputs: { text } })
    );
    expect(refusedByUser).toContain("Obergrenze");
  });

  test("gespeicherte Prompts: auch ein Update zählt gegen die Bytes, unter der Grenze geht Ändern weiter", async ({ account }) => {
    const client = await asUser(account);
    // Small rows lie far below the budget; only enlarging row by row fills it.
    await seed("saved_prompts", 200, () => ({ user_id: account.id, outputs: {} }));
    const { data: rows, error } = await client.from("saved_prompts").select("id").eq("user_id", account.id);
    expect(error).toBeNull();

    const text = randomBytes(140_000).toString("base64");
    let grown = 0;
    let refusal: string | undefined;
    for (const row of rows ?? []) {
      const res = await client.from("saved_prompts").update({ outputs: { text } }).eq("id", row.id);
      if (res.error) {
        refusal = res.error.message;
        break;
      }
      grown += 1;
    }
    expect(refusal).toContain("Obergrenze");
    expect(grown * text.length).toBeGreaterThan(0.9 * ACCOUNT_CEILINGS.savedPrompts.bytes);

    // The refused update is rolled back, the account lies just under the limit: shrinking works.
    const shrunk = await client.from("saved_prompts").update({ outputs: {} }).eq("id", rows![0].id);
    expect(shrunk.error).toBeNull();
  });

  test("Dateizeilen", async ({ account }) => {
    const client = await asUser(account);
    await makeAdmin(account);
    const perProject = 20;
    const projects: string[] = [];
    for (let i = 0; i <= ACCOUNT_CEILINGS.projectFiles.rows / perProject; i += 1) {
      projects.push(await createProject(client, account, `P${i}`));
    }

    // All rows point to a single small object, only the number of rows counts here.
    const path = `${account.id}/${projects[0]}/notizen.md`;
    const upload = await client.storage.from("project-files").upload(path, "# Notizen", { contentType: "text/plain" });
    expect(upload.error).toBeNull();
    const row = (projectId: string) => ({
      project_id: projectId,
      user_id: account.id,
      name: "notizen.md",
      storage_path: path,
      size_bytes: 9,
    });

    try {
      for (const projectId of projects.slice(0, -1)) {
        const { error } = await adminClient()
          .from("project_files")
          .insert(Array.from({ length: perProject }, () => row(projectId)));
        expect(error).toBeNull();
      }
      const refused = await client.from("project_files").insert(row(projects.at(-1)!));
      expect(refused.error?.message).toContain("Obergrenze");
    } finally {
      await removeObjects(account, [projects[0]]);
    }
  });

  test("Speicher: das Byte-Budget gilt auch für Objekte ohne Zeile", async ({ account }) => {
    const client = await asUser(account);
    const bucket = client.storage.from("project-files");
    const projects = await Promise.all(
      Array.from({ length: PLAN_LIMITS.free.projects }, (_, i) => createProject(client, account, `P${i}`))
    );
    const blob = randomBytes(2 * MIB);
    const fits = ACCOUNT_CEILINGS.projectFileStorage.bytes / blob.length;

    try {
      for (let i = 0; i < fits; i += 1) {
        const { error } = await bucket.upload(`${account.id}/${projects[i % projects.length]}/${i}.png`, blob, {
          contentType: "image/png",
        });
        expect(error, `Objekt ${i}`).toBeNull();
      }
      const { error } = await bucket.upload(`${account.id}/${projects[0]}/zuviel.png`, blob, {
        contentType: "image/png",
      });
      expect(error?.message).toMatch(/row-level security/i);
    } finally {
      await removeObjects(account, projects);
    }
  });
});
