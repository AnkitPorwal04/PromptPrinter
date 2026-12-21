import { readFile } from "node:fs/promises";
import { test, expect, adminClient, createAccount, makeAdmin, removeAccount, sendFirstMessage } from "./support/fixtures";

// The account belongs to the user: they can take their data along, choose the language and delete the account with everything stored.

test.describe("Konto", () => {
  test("der Datenexport enthält die eigenen Daten, aber nichts Fremdes und keine Geheimnisse", async ({
    signedIn: { page, account },
  }) => {
    await makeAdmin(account);
    await sendFirstMessage(page, "Frage für den Export", { name: "briefing.txt", content: "Inhalt der Datei" });

    // A second account with a chat: its content must appear nowhere in the first's export (RLS plus the explicit user_id filtering).
    const other = await createAccount("other");
    try {
      const admin = adminClient();
      const { data: conversation } = await admin
        .from("conversations")
        .insert({ user_id: other.id, title: "GEHEIMER-TITEL-DES-ANDEREN" })
        .select("id")
        .single();
      await admin.from("messages").insert({
        conversation_id: conversation!.id,
        user_id: other.id,
        role: "user",
        content: "GEHEIME-NACHRICHT-DES-ANDEREN",
      });
      // An own saved prompt with two versions and a foreign one: the history (migration 0061) belongs in the export, the foreign one doesn't.
      const { data: own } = await admin
        .from("saved_prompts")
        .insert({ user_id: account.id, outputs: { prompt: "Erste Fassung", title: "Export" } })
        .select("id")
        .single();
      await admin.from("saved_prompts").update({ outputs: { prompt: "Zweite Fassung", title: "Export" } }).eq("id", own!.id);
      await admin.from("saved_prompts").insert({ user_id: other.id, outputs: { prompt: "GEHEIMER-PROMPT-DES-ANDEREN" } });

      await page.goto("/settings");
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("link", { name: "Daten herunterladen" }).click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/^promptprinter-export-\d{4}-\d{2}-\d{2}\.json$/);

      const raw = await readFile((await download.path())!, "utf8");
      const data = JSON.parse(raw);

      expect(data.exportVersion).toBe(1);
      expect(data.messages.map((m: { content: string }) => m.content)).toContain("Frage für den Export");
      expect(data.messageAttachments).toHaveLength(1);
      expect(data.messageAttachments[0].name).toBe("briefing.txt");
      expect(data.savedPromptVersions).toEqual([
        expect.objectContaining({ promptId: own!.id, version: 1, content: "Erste Fassung" }),
        expect.objectContaining({ promptId: own!.id, version: 2, content: "Zweite Fassung" }),
      ]);

      // Nothing foreign, and no secrets or internals.
      expect(raw).not.toContain("GEHEIME");
      expect(raw).not.toMatch(/storage_path|storagePath|encrypted_key|service_role/);
      expect(raw).not.toContain("Inhalt der Datei"); // file contents are deliberately not included
    } finally {
      await removeAccount(other.id);
    }
  });

  test("die Sprache lässt sich wechseln und bleibt nach dem Neuladen und am Konto erhalten", async ({
    signedIn: { page, account },
  }) => {
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Einstellungen", level: 1 })).toBeVisible();

    await page.getByRole("radio", { name: /English/ }).click();
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");

    await page.reload();
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();

    // For another device the language also stands in the profile.
    await expect
      .poll(async () => {
        const { data } = await adminClient().from("profiles").select("settings").eq("id", account.id).maybeSingle();
        return (data?.settings as { locale?: string } | null)?.locale;
      })
      .toBe("en");
  });

  test("Konto löschen entfernt Nutzer, Chats und die Dateien im Speicher", async ({
    signedIn: { page, account },
  }) => {
    await makeAdmin(account);
    const admin = adminClient();
    await sendFirstMessage(page, "Frage vor dem Löschen", { name: "weg.txt", content: "wird gelöscht" });

    const { data: attachment } = await admin
      .from("message_attachments")
      .select("storage_path")
      .eq("user_id", account.id)
      .single();
    const before = await admin.storage.from("chat-attachments").download(attachment!.storage_path);
    expect(before.error, "die Datei liegt vor dem Löschen im Speicher").toBeNull();

    await page.goto("/settings");
    await page.getByRole("button", { name: "Löschen" }).last().click();
    const dialog = page.getByRole("dialog", { name: /Konto/ });
    await dialog.getByPlaceholder(account.email).fill(account.email);
    await dialog.getByRole("button", { name: "Konto löschen" }).click();

    // After that the session is closed: the app leads back to the sign-in.
    await expect(page).toHaveURL(/\/($|login)/, { timeout: 30_000 });
    await page.goto("/chats/new");
    await expect(page).toHaveURL(/\/login/);

    // The account doesn't exist any more, and nothing that hung on it either.
    const lookup = await admin.auth.admin.getUserById(account.id);
    expect(lookup.data.user).toBeNull();
    expect((await admin.from("conversations").select("id").eq("user_id", account.id)).data).toHaveLength(0);
    expect((await admin.from("messages").select("id").eq("user_id", account.id)).data).toHaveLength(0);
    expect((await admin.from("message_attachments").select("id").eq("user_id", account.id)).data).toHaveLength(0);
    const after = await admin.storage.from("chat-attachments").download(attachment!.storage_path);
    expect(after.error, "die Datei darf nach dem Löschen des Kontos nicht mehr im Speicher liegen").not.toBeNull();

    // Signing in with the old credentials doesn't work any more.
    const res = await page.request.post("/api/auth", {
      data: { action: "sign-in", email: account.email, password: account.password },
    });
    expect(res.status()).toBe(400);
  });
});
