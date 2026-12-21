import { test, expect, adminClient } from "./support/fixtures";
import { E2E_ORIGIN } from "./support/env";
import { FILE_MARKER, MISSING_REPO_URL, OPENAI_KEY, REPO } from "./support/fakes.cjs";
import { outboundRequests } from "./support/outbound";

// The project memory against the local stack: an uploaded file and a GitHub repo, analysed with the account's own key. GitHub and
// OpenAI are the stand-ins (support/fakes.cjs): their answer names the state of the repo and the file only if both arrived at the "model".

test.describe("Projekt-Gedächtnis", () => {
  test("Repo und Datei analysieren, Fehler beim unbekannten Repo, Stand bleibt, löschen", async ({
    signedIn: { page, account },
  }) => {
    const admin = adminClient();
    // Saved through the same route as in the settings: it checks the key at the provider and encrypts it.
    const saved = await page.request.post("/api/settings/api-key", {
      headers: { origin: E2E_ORIGIN },
      data: { apiKey: OPENAI_KEY },
    });
    expect(saved.status(), await saved.text()).toBe(200);

    const { data: project, error } = await admin
      .from("projects")
      .insert({ user_id: account.id, name: "Küchenhelfer", type: "software" })
      .select("id")
      .single();
    expect(error).toBeNull();
    const projectId = project!.id as string;
    const brainRow = async () =>
      (await admin.from("project_brains").select("*").eq("project_id", projectId).maybeSingle()).data;

    await page.goto(`/projects/${projectId}`);
    const card = page.getByRole("region", { name: "Projekt-Gedächtnis" });
    const repo = card.getByLabel("GitHub-Repository, optional");
    const analyze = card.getByRole("button", { name: "Projekt analysieren" });
    // The button becomes operable only through the page's state: a field filled before hydrating doesn't count.
    await expect(async () => {
      await repo.fill("");
      await repo.fill(MISSING_REPO_URL);
      await expect(analyze).toBeEnabled({ timeout: 1_000 });
    }).toPass({ timeout: 30_000 });

    // ── A repo that doesn't exist ─────────────────────────────────────────────
    await analyze.click();
    await expect(card.getByText("Das Repository konnte nicht gelesen werden.")).toBeVisible({ timeout: 30_000 });
    expect(await brainRow()).toMatchObject({ status: "failed", error_code: "repo_not_found" });

    // ── Upload file, then analyse repo and file together ──────────────────────
    await page.locator('input[type="file"]').setInputFiles({
      name: "kuechenplan.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(`# Küchenplan\n\n${FILE_MARKER}: montags wird eingekauft.\n`, "utf8"),
    });
    await expect(page.getByText("kuechenplan.md")).toBeVisible({ timeout: 30_000 });

    await repo.fill(REPO.url);
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith(`/api/projects/${projectId}/brain`) && r.request().method() === "POST"),
      card.getByRole("button", { name: /Projekt analysieren|Neu analysieren/ }).click(),
    ]);
    expect(response.status(), await response.text()).toBe(200);

    const shows = async () => {
      await expect(card.getByText("Rezeptverwaltung aus dem Beispiel-Repo.")).toBeVisible({ timeout: 30_000 });
      await expect(card.getByRole("list", { name: "Stack" }).getByRole("listitem")).toHaveText(["Next.js", "React"]);
      await expect(card.getByRole("list", { name: "Eckdaten" })).toContainText("Küchenplan aus der hochgeladenen Datei");
      await expect(card.getByText(/2 Quellen/)).toBeVisible();
    };
    await shows();

    expect(await brainRow()).toMatchObject({
      status: "ready",
      user_id: account.id,
      repo_url: REPO.url,
      repo_ref: REPO.sha,
      error_code: null,
      sources: [
        { kind: "repo", name: `${REPO.owner}/${REPO.name}`, ref: REPO.sha },
        { kind: "file", name: "kuechenplan.md" },
      ],
    });
    // The import fetched the files from the raw host, not through the API's quota.
    expect(outboundRequests("raw.githubusercontent.com").map((r) => r.path)).toContain(
      `/${REPO.owner}/${REPO.name}/main/package.json`
    );

    // ── After reloading the state from the database stands ────────────────────
    await page.reload();
    await shows();

    // ── Delete ────────────────────────────────────────────────────────────────
    await expect(async () => {
      await card.getByRole("button", { name: "Gedächtnis löschen" }).click();
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 30_000 });
    await page.getByRole("dialog").getByRole("button", { name: "Gedächtnis löschen" }).click();
    await expect(card.getByText("Rezeptverwaltung aus dem Beispiel-Repo.")).toHaveCount(0);
    await expect.poll(brainRow).toBeNull();
  });
});
