import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { test, expect, adminClient, createAccount, makeAdmin, removeAccount, type Account } from "./support/fixtures";
import { E2E_ORIGIN } from "./support/env";
import {
  exportCode,
  exportJson,
  exportPromptFile,
  type ExportCode,
  type ExportTarget,
  type PromptExportInput,
} from "../src/shared/lib/prompt-export";

// Reusing a saved prompt against the local stack: filling in placeholders on /prompts and on a shared link, "Use as starting
// point" in the global and in the project chat (the real session and RLS read the prompt, a foreign ID gives an empty chat), every export in the preview and the file as a download.

const PROMPT = "Du schreibst kurze, höfliche Briefe.\n\nSchreib an [Name des Vermieters] wegen [Thema].";
const TITLE = "Brief an den Vermieter";
const START = `Pass diesen Prompt an: \n\n${PROMPT}`;

async function savePrompt(account: Account, projectId: string | null = null): Promise<string> {
  const { data, error } = await adminClient()
    .from("saved_prompts")
    .insert({ user_id: account.id, project_id: projectId, outputs: { title: TITLE, prompt: PROMPT } })
    .select("id")
    .single();
  expect(error).toBeNull();
  return data!.id as string;
}

async function openCard(page: Page) {
  await page.getByRole("button", { name: TITLE }).click();
}

test.describe("Gespeicherten Prompt wiederverwenden", () => {
  test("Platzhalter ausfüllen und jeder Export auf /prompts", async ({ signedIn: { page, account } }) => {
    await savePrompt(account);
    await page.goto("/prompts");
    await openCard(page);

    await page.getByRole("button", { name: "Platzhalter ausfüllen (2)" }).click();
    await page.getByRole("textbox", { name: "Name des Vermieters" }).fill("Frau Muster");
    await expect(page.locator("pre", { hasText: "Schreib an Frau Muster wegen [Thema]." })).toBeVisible();

    await page.getByRole("button", { name: "Für Entwickler exportieren" }).click();
    const fill = { values: { "name des vermieters": "Frau Muster" }, skipped: new Set<string>() };
    const preview = page.getByLabel("Vorschau des Exports");
    // Verbatim, without toHaveText's whitespace normalisation: indentation and lines count.
    const shows = (text: string) => expect.poll(() => preview.textContent()).toBe(text);
    const pick = (group: string, name: string) =>
      page.getByRole("group", { name: group }).getByRole("button", { name, exact: true }).click();
    const targets: [ExportTarget, string][] = [
      ["openai", "OpenAI-kompatibel"],
      ["anthropic", "Anthropic"],
      ["gemini", "Gemini"],
    ];
    const codes: [ExportCode, string][] = [
      ["curl", "curl"],
      ["python", "Python"],
      ["javascript", "JavaScript"],
    ];

    for (const split of [false, true]) {
      const input: PromptExportInput = { prompt: PROMPT, title: TITLE, fill, systemFromFirstParagraph: split };
      if (split) await page.getByLabel("Ersten Absatz als Systemnachricht").check();
      for (const [target, targetLabel] of targets) {
        await pick("Format", "JSON");
        await pick("Schnittstelle", targetLabel);
        await shows(exportJson(target, input));
        for (const [code, codeLabel] of codes) {
          await pick("Format", codeLabel);
          await shows(exportCode(target, code, input));
        }
      }
      await pick("Format", ".prompt.md");
      const file = exportPromptFile(input);
      await shows(file);
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Herunterladen" }).click(),
      ]);
      expect(download.suggestedFilename()).toBe("brief-an-den-vermieter.prompt.md");
      expect(await readFile((await download.path())!, "utf8")).toBe(file);
    }
  });

  test("Als Ausgangspunkt im globalen Chat: nur ins Eingabefeld, nichts gesendet", async ({ signedIn: { page, account } }) => {
    // For the counter-check at the end: a sent turn without limit on the server key (stub mode).
    await makeAdmin(account);
    const id = await savePrompt(account);
    // Every request to the chat, from before opening on.
    const sent: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && new URL(r.url()).pathname === "/api/chat") sent.push(r.postData() ?? "");
    });
    const conversations = async () => {
      const { count, error } = await adminClient()
        .from("conversations")
        .select("id", { count: "exact", head: true })
        .eq("user_id", account.id);
      expect(error).toBeNull();
      return count;
    };
    await page.goto("/prompts");
    await openCard(page);
    await page.getByRole("link", { name: `Neuen Chat mit „${TITLE}“ als Ausgangspunkt beginnen` }).click();

    await expect(page).toHaveURL(`${E2E_ORIGIN}/chats/new?from=${id}`);
    const composer = page.getByLabel("Nachricht an Finn");
    await expect(composer).toHaveValue(START);
    await expect(composer).toBeFocused();
    expect(await composer.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe("Pass diesen Prompt an: ".length);
    // Nothing sent. Focus and cursor are set by the page after hydrating; a send on opening would come from the same pass.
    // Playwright reports requests in the order the page makes them: once the marker is there, a request to the chat before it would already have been recorded.
    await Promise.all([
      page.waitForRequest((r) => r.url().endsWith("/api/health?nach-dem-oeffnen")),
      page.evaluate(() => fetch("/api/health?nach-dem-oeffnen").then(() => undefined)),
    ]);
    expect(sent).toEqual([]);
    await expect(page).toHaveURL(`${E2E_ORIGIN}/chats/new?from=${id}`);
    expect(await conversations()).toBe(0);

    // The counter-check: only the own click sends, exactly once and exactly this text. A send that came later than the marker would
    // stand until the answer as a second request and second chat beside it, and a changed chat address would leave the list empty.
    await composer.press("End");
    await composer.pressSequentially("kürzer");
    await page.getByRole("button", { name: "Senden" }).click();
    await expect(page.getByText("Demo-Antwort")).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/chats\/[0-9a-f-]{36}$/);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("Pass diesen Prompt an: kürzer");
    expect(await conversations()).toBe(1);
  });

  test("Als Ausgangspunkt im Projekt-Chat, dann gesendet", async ({ signedIn: { page, account } }) => {
    const admin = adminClient();
    const { data: project, error } = await admin.from("projects").insert({ user_id: account.id, name: "Wohnung" }).select("id").single();
    expect(error).toBeNull();
    const projectId = project!.id as string;
    const id = await savePrompt(account, projectId);

    await page.goto(`/projects/${projectId}/results`);
    await openCard(page);
    await page.getByRole("link", { name: /als Ausgangspunkt beginnen/ }).click();
    await expect(page).toHaveURL(`${E2E_ORIGIN}/projects/${projectId}/chats/new?from=${id}`);
    const composer = page.getByLabel("Nachricht an Finn");
    await expect(composer).toHaveValue(START);

    await composer.press("End");
    await composer.pressSequentially("kürzer");
    await page.getByRole("button", { name: "Senden" }).click();
    await expect(page.getByText("Demo-Antwort")).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/chats/[0-9a-f-]{36}$`));
    const { data: messages } = await admin
      .from("messages")
      .select("role, content")
      .eq("user_id", account.id)
      .eq("role", "user");
    expect(messages?.[0]?.content).toBe(`Pass diesen Prompt an: kürzer\n\n${PROMPT}`);
  });

  test("eine fremde oder unsinnige ID startet einen leeren Chat", async ({ signedIn: { page } }) => {
    const other = await createAccount("vorlage-fremd");
    try {
      const foreignId = await savePrompt(other);
      for (const from of [foreignId, "abc", "00000000-0000-4000-8000-000000000000"]) {
        const res = await page.goto(`/chats/new?from=${from}`);
        expect(res?.status()).toBe(200);
        await expect(page.getByLabel("Nachricht an Finn")).toHaveValue("");
      }
      await expect(page.getByText("Schreib an [Name des Vermieters]")).toHaveCount(0);
    } finally {
      await removeAccount(other.id);
    }
  });

  test("Platzhalter ausfüllen auf einem geteilten Link", async ({ signedIn: { page, account }, browser }) => {
    const id = await savePrompt(account);
    const shared = await page.request.post(`/api/prompts/${id}/share`, { headers: { origin: E2E_ORIGIN } });
    expect(shared.status(), await shared.text()).toBe(200);
    const { token } = (await shared.json()) as { token: string };

    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(`/shared/${token}`);
    // The visitor is signed out and sees the English page.
    await visitor.getByRole("button", { name: "Fill in placeholders (2)" }).click();
    await expect(visitor.getByText("What you enter stays in this browser and goes to no one.")).toBeVisible();
    await visitor.getByRole("textbox", { name: "Thema" }).fill("Heizung");
    await expect(visitor.locator("pre", { hasText: "Schreib an [Name des Vermieters] wegen Heizung." })).toBeVisible();
  });
});
