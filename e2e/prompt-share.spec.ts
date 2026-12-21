import { test, expect, adminClient, createAccount, removeAccount } from "./support/fixtures";
import { E2E_ORIGIN, localSupabase } from "./support/env";

// Sharing by link against the local stack (migration 0057): real session, real RLS, real composite foreign key. A second account
// may not share the prompt, the public page shows only title and text, and after revoking the link leads into nothing.

test.describe("Gespeicherten Prompt per Link teilen", () => {
  test("teilt, zeigt öffentlich ohne Angaben zur Person und widerruft", async ({ signedIn: { page, account }, browser }) => {
    const other = await createAccount("prompt-share-fremd");
    try {
      const admin = adminClient();
      const { data, error } = await admin
        .from("saved_prompts")
        .insert({ user_id: account.id, project_id: null, outputs: { title: "Sommerfest", prompt: "Schreibe eine Einladung zum Sommerfest" } })
        .select("id")
        .single();
      expect(error).toBeNull();
      const promptId = data!.id as string;
      const headers = { origin: E2E_ORIGIN };

      // Foreign account: the prompt doesn't exist for it.
      const foreign = await admin.from("prompt_shares").insert({ token: "a".repeat(32), prompt_id: promptId, user_id: other.id });
      expect(foreign.error?.code).toBe("23503");

      const shared = await page.request.post(`/api/prompts/${promptId}/share`, { headers });
      expect(shared.status(), await shared.text()).toBe(200);
      const { token } = (await shared.json()) as { token: string };
      expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
      // A second share gives the same token.
      expect((await (await page.request.post(`/api/prompts/${promptId}/share`, { headers })).json()).token).toBe(token);

      // Ohne Anmeldung, in einem frischen Kontext.
      const visitor = await (await browser.newContext()).newPage();
      const res = await visitor.goto(`/shared/${token}`);
      expect(res?.status()).toBe(200);
      await expect(visitor.getByRole("heading", { level: 1, name: "Sommerfest" })).toBeVisible();
      await expect(visitor.getByText("Schreibe eine Einladung zum Sommerfest")).toBeVisible();
      const html = await visitor.content();
      expect(html).not.toContain(account.email);
      expect(html).toMatch(/<meta name="robots" content="noindex, nofollow/);

      // anon doesn't read the table.
      const local = localSupabase();
      const anon = await visitor.request.get(`${local.url}/rest/v1/prompt_shares?select=*`, {
        headers: { apikey: local.anonKey },
      });
      expect(await anon.json()).not.toEqual(expect.arrayContaining([expect.objectContaining({ token })]));

      const revoked = await page.request.delete(`/api/prompts/${promptId}/share`, { headers });
      expect(revoked.status()).toBe(200);
      expect((await visitor.goto(`/shared/${token}`))?.status()).toBe(404);
    } finally {
      await removeAccount(other.id);
    }
  });
});
