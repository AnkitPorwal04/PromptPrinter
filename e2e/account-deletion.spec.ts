import { test, expect, adminClient, createAccount, removeAccount, signIn } from "./support/fixtures";
import { E2E_ORIGIN } from "./support/env";

// Deleting an account with own keys against the local stack. The deletion trigger on user_api_keys runs when deleting from
// auth.users under the auth server's role, which only the real database shows.

async function addKeys(userId: string) {
  const { error } = await adminClient()
    .from("user_api_keys")
    .insert([
      { user_id: userId, provider: "anthropic", encrypted_key: "egal", is_active: true },
      { user_id: userId, provider: "openai", encrypted_key: "egal", is_active: false },
    ]);
  if (error) throw new Error(`E2E: Keys konnten nicht angelegt werden: ${error.message}`);
}

// The browser may delete chats through the Data API, their files then stay without a row (#377).
test("Konto löschen räumt auch Dateien ohne Zeile aus beiden Speichern", async ({ browser }) => {
  const account = await createAccount("konto-mit-waisen");
  const admin = adminClient();
  const orphans = [
    { bucket: "chat-attachments", folder: `${account.id}/geloeschter-chat`, name: "waise.txt" },
    { bucket: "project-files", folder: `${account.id}/geloeschtes-projekt`, name: "waise.md" },
  ];
  const context = await browser.newContext({ baseURL: E2E_ORIGIN });
  try {
    for (const { bucket, folder, name } of orphans) {
      const { error } = await admin.storage.from(bucket).upload(`${folder}/${name}`, "Waise", { contentType: "text/plain" });
      expect(error).toBeNull();
    }
    const page = await context.newPage();
    await signIn(page, account);
    const res = await page.request.delete("/api/account", { headers: { origin: E2E_ORIGIN } });
    expect(res.status(), await res.text()).toBe(200);

    for (const { bucket, folder } of orphans) {
      const { data, error } = await admin.storage.from(bucket).list(folder);
      expect(error).toBeNull();
      expect(data, bucket).toEqual([]);
    }
  } finally {
    await context.close();
    for (const { bucket, folder, name } of orphans) await admin.storage.from(bucket).remove([`${folder}/${name}`]);
    await removeAccount(account.id);
  }
});

test.describe("Konto mit eigenen Keys", () => {
  test("Konto mit aktivem eigenem Key lässt sich löschen", async ({ browser }) => {
    const account = await createAccount("konto-mit-key");
    await addKeys(account.id);
    const context = await browser.newContext({ baseURL: E2E_ORIGIN });
    try {
      const page = await context.newPage();
      await signIn(page, account);
      const res = await page.request.delete("/api/account", { headers: { origin: E2E_ORIGIN } });
      expect(res.status(), await res.text()).toBe(200);

      const { data } = await adminClient().auth.admin.getUserById(account.id);
      expect(data.user).toBeNull();
      const { data: rows, error } = await adminClient().from("user_api_keys").select("id").eq("user_id", account.id);
      expect(error).toBeNull();
      expect(rows).toEqual([]);
    } finally {
      await context.close();
      await adminClient().from("user_api_keys").delete().eq("user_id", account.id);
      await removeAccount(account.id);
    }
  });

  test("der nächste Key rückt nach, wenn der aktive gelöscht wird", async () => {
    const account = await createAccount("key-rueckt-nach");
    await addKeys(account.id);
    try {
      const admin = adminClient();
      const deleted = await admin.from("user_api_keys").delete().eq("user_id", account.id).eq("provider", "anthropic");
      expect(deleted.error).toBeNull();
      const { data: rows } = await admin.from("user_api_keys").select("provider, is_active").eq("user_id", account.id);
      expect(rows).toEqual([{ provider: "openai", is_active: true }]);
    } finally {
      await adminClient().from("user_api_keys").delete().eq("user_id", account.id);
      await removeAccount(account.id);
    }
  });
});
