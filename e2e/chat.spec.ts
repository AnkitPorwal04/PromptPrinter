import { test, expect, adminClient, makeAdmin, sendFirstMessage } from "./support/fixtures";

// The core of the product: send a question, get an answer, after reloading both are still there. Chat runs in stub mode (no model
// provider in the test environment): the answer is the demo answer from features/chat/lib/chat-stub.ts. That the REAL answer is
// right isn't checked by a smoke test, that is llm.test.ts's and the route tests' business.

const QUESTION = "Ich möchte eine App für Hundetrainer bauen";

test.describe("Chat", () => {
  test("Frage senden, Demo-Antwort kommt, nach dem Neuladen ist alles noch da", async ({
    signedIn: { page, account },
  }) => {
    await makeAdmin(account);

    await page.goto("/chats/new");
    await page.getByLabel("Nachricht an Finn").fill(QUESTION);
    await page.getByRole("button", { name: "Senden" }).click();

    // The demo answer proves in passing that no real model provider was asked, even if `.env.local` carries a Z.ai key.
    await expect(page.getByText("Demo-Antwort")).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/chats\/[0-9a-f-]{36}/);

    await page.reload();
    const transcript = page.getByRole("log");
    await expect(transcript.getByText(QUESTION, { exact: true })).toBeVisible();
    await expect(transcript.getByText("Demo-Antwort")).toBeVisible();

    // In the database: exactly one question and one answer, in this order.
    const { data: messages } = await adminClient()
      .from("messages")
      .select("role, content")
      .eq("user_id", account.id)
      .order("created_at", { ascending: true });
    expect(messages?.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(messages?.[0].content).toBe(QUESTION);
  });

  test("Neu erzeugen ersetzt die letzte Antwort, die Frage bleibt einmal stehen", async ({
    signedIn: { page, account },
  }) => {
    await makeAdmin(account);
    const conversationId = await sendFirstMessage(page, QUESTION);
    const messages = async () => {
      const { data, error } = await adminClient()
        .from("messages")
        .select("id, role, content")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: true });
      expect(error).toBeNull();
      return data!;
    };
    await expect.poll(async () => (await messages()).map((m) => m.role)).toEqual(["user", "assistant"]);
    const [question, firstReply] = await messages();

    // Reloaded, the page carries the identifiers from the database. The send button becomes operable only through the page's state: after that "Regenerate" listens too.
    await page.reload();
    const composer = page.getByLabel("Nachricht an Finn");
    await expect(async () => {
      await composer.fill("");
      await composer.fill("x");
      await expect(page.getByRole("button", { name: "Senden" })).toBeEnabled({ timeout: 1_000 });
    }).toPass({ timeout: 30_000 });
    await composer.fill("");

    const [request, response] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith("/api/chat") && r.method() === "POST"),
      page.waitForResponse((r) => r.url().endsWith("/api/chat") && r.request().method() === "POST"),
      page.getByRole("button", { name: "Neu erzeugen" }).click(),
    ]);
    expect(request.postDataJSON()).toMatchObject({ conversationId, replaceMessageId: firstReply.id });
    expect(response.status()).toBe(200);

    // The old answer goes only when the new one is stored: afterwards exactly one question and a different answer.
    await expect.poll(async () => (await messages()).filter((m) => m.id === firstReply.id)).toEqual([]);
    const after = await messages();
    expect(after.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(after[0].id).toBe(question.id);
    expect(after[1].content).toContain("Demo-Antwort");

    const transcript = page.getByRole("log");
    await expect(transcript.getByText("Demo-Antwort")).toHaveCount(1);
    await page.reload();
    await expect(transcript.getByText(QUESTION, { exact: true })).toHaveCount(1);
    await expect(transcript.getByText("Demo-Antwort")).toHaveCount(1);
  });

  test("ein Textanhang wird mit der Frage gespeichert und ist nach dem Neuladen noch da", async ({
    signedIn: { page, account },
  }) => {
    await makeAdmin(account);
    const fileText = "Zielgruppe: Hundetrainer in Zürich.\nWichtig: Terminbuchung per Handy.";

    await page.goto("/chats/new");
    await page.getByTestId("attachment-input").setInputFiles({
      name: "briefing.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(fileText, "utf8"),
    });
    // The attachment stands as a chip in the composer before anything is sent.
    const tray = page.getByRole("list", { name: "Anhänge" });
    await expect(tray).toContainText("briefing.txt");

    await page.getByLabel("Nachricht an Finn").fill("Lies bitte das Briefing.");
    await page.getByRole("button", { name: "Senden" }).click();
    await expect(page.getByText("Demo-Antwort")).toBeVisible({ timeout: 30_000 });
    // First wait for the chat's address: a reload on /chats/new would show the empty start, not the stored history.
    await expect(page).toHaveURL(/\/chats\/[0-9a-f-]{36}/);

    // After reloading the attachment still hangs on the message: it comes from the database, not from the page's state.
    await page.reload();
    await expect(page.getByRole("list", { name: "Anhänge" })).toContainText("briefing.txt");

    // Counter-check at the source: row AND file in storage, and the file is byte-identical with what was uploaded.
    const admin = adminClient();
    const { data: rows } = await admin
      .from("message_attachments")
      .select("name, kind, media_type, size_bytes, storage_path")
      .eq("user_id", account.id);
    expect(rows).toHaveLength(1);
    expect(rows?.[0]).toMatchObject({
      name: "briefing.txt",
      kind: "text",
      media_type: "text/plain",
      size_bytes: Buffer.byteLength(fileText, "utf8"),
    });
    expect(rows?.[0].storage_path.startsWith(`${account.id}/`)).toBe(true);

    const { data: blob, error } = await admin.storage.from("chat-attachments").download(rows![0].storage_path);
    expect(error).toBeNull();
    expect(await blob!.text()).toBe(fileText);
  });

  test("am fertigen Prompt: In Claude öffnen kopiert und öffnet einen leeren Chat, der Probelauf antwortet sichtbar", async ({
    signedIn: { page, account },
  }) => {
    await makeAdmin(account);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    // Nothing leaves the test: claude.ai gets an empty page.
    await page.context().route("https://claude.ai/**", (route) => route.fulfill({ status: 200, body: "ok" }));

    await page.goto("/chats/new");
    await page.getByLabel("Nachricht an Finn").fill(QUESTION);
    await page.getByRole("button", { name: "Senden" }).click();
    await expect(page.getByText("Demo-Antwort")).toBeVisible({ timeout: 30_000 });

    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("button", { name: "In Claude öffnen" }).click(),
    ]);
    await popup.waitForLoadState();
    expect(popup.url()).toBe("https://claude.ai/new");
    await expect(page.getByText("Kopiert, einfach dort einfügen.")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(QUESTION);
    await popup.close();

    // Without a server provider (test environment) the trial run answers with a clear rejection instead of an invented answer.
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/api/test-run")),
      page.getByRole("button", { name: /Probelauf/ }).click(),
    ]);
    expect(response.status()).toBe(503);
    await expect(page.getByRole("alert").filter({ hasText: "nicht richtig eingerichtet" })).toBeVisible();
  });

  test("ein frisches Free-Konto hat drei Gratis-Prompts, danach den Key-Hinweis und keinen Fehler zum Wiederholen", async ({
    signedIn: { page },
  }) => {
    await page.goto("/chats/new");
    await expect(page.getByTestId("free-prompts-left")).toHaveText("Noch 3 Gratis-Prompts");
    // After the first turn the page reloads as /chats/[id]; a field filled before hydrating leaves out "Send". So fill until the button is active, only then send.
    const send = async (text: string) => {
      await expect(async () => {
        await page.getByLabel("Nachricht an Finn").fill(text);
        await expect(page.getByRole("button", { name: "Senden" })).toBeEnabled({ timeout: 1_000 });
      }).toPass({ timeout: 30_000 });
      await page.getByRole("button", { name: "Senden" }).click();
    };
    // The demo answer carries a finished prompt: every turn is a free prompt (server/free-trial.ts).
    for (const left of ["Noch 2 Gratis-Prompts", "Noch 1 Gratis-Prompt"]) {
      await send("Ein Prompt für einen Brief");
      await expect(page.getByTestId("free-prompts-left")).toHaveText(left, { timeout: 30_000 });
      await expect(page).toHaveURL(/\/chats\/[0-9a-f-]{36}/);
    }
    await send("Noch einer");
    await expect(page.getByText("Ab hier brauche ich deinen eigenen KI-Key.")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("free-prompts-left")).toHaveCount(0);
    // The hint takes the key itself right away, through the key assistant. The link to the settings is the way for another provider.
    await expect(
      page.getByRole("link", { name: "Anderer Anbieter? Zu den Einstellungen" })
    ).toHaveAttribute("href", "/settings#api-keys");

    // If it sends anyway, the server refuses with 403 (byokRequired). The page then shows the same hint, no "Try again" button that would only repeat the same 403.
    await expect(async () => {
      await page.getByLabel("Nachricht an Finn").fill("Hallo");
      await expect(page.getByRole("button", { name: "Senden" })).toBeEnabled({ timeout: 1_000 });
    }).toPass({ timeout: 30_000 });
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/api/chat") && r.request().method() === "POST"),
      page.getByRole("button", { name: "Senden" }).click(),
    ]);
    expect(response.status()).toBe(403);
    await expect(page.getByText("Ab hier brauche ich deinen eigenen KI-Key.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Erneut/ })).toHaveCount(0);
  });
});
