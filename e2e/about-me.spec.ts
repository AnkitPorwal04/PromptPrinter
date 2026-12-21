import { test, expect, adminClient } from "./support/fixtures";

// "About me" against the local stack (migration 0056): the card in the settings writes profiles.about_me directly through the
// browser client, so the column right and the database's length limit really apply.

test.describe("Über mich", () => {
  test("speichert die Angaben und lädt sie wieder", async ({ signedIn: { page, account } }) => {
    await page.goto("/settings");
    const field = page.getByLabel("Über mich", { exact: true });
    await field.fill("Lehrerin, schreibe auf Deutsch, mag einen lockeren Ton");
    await page.getByRole("button", { name: "Speichern", exact: true }).first().click();
    await expect(page.getByText("Gespeichert. Ich nehme es ab dem nächsten Chat mit.")).toBeVisible();

    const { data } = await adminClient().from("profiles").select("about_me").eq("id", account.id).single();
    expect(data?.about_me).toBe("Lehrerin, schreibe auf Deutsch, mag einen lockeren Ton");

    await page.reload();
    await expect(page.getByLabel("Über mich", { exact: true })).toHaveValue("Lehrerin, schreibe auf Deutsch, mag einen lockeren Ton");

    // The limit stands in the database, not only in the form.
    const tooLong = await adminClient().from("profiles").update({ about_me: "x".repeat(1001) }).eq("id", account.id);
    expect(tooLong.error?.code).toBe("23514");
  });
});
