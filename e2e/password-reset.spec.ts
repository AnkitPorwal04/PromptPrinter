import { createClient } from "@supabase/supabase-js";
import { test, expect } from "./support/fixtures";
import { localSupabase, stackSiteUrl } from "./support/env";
import { callbackLink, deleteMailsFor, waitForMail } from "./support/mailbox";

// The password reset through the REAL mail: form → mail in the mailbox → link → new password → sign-in. Locally the confirmation
// mail is off, and the reset link is an interplay of the template (supabase/templates/recovery.html), the stack's site URL and the
// route /auth/callback, which would otherwise be noticed only in production when it breaks.
// What is checked is the template from the repository. What stands in production's dashboard this test doesn't see (docs/SETUP.md, "Auth emails").

const NEW_PASSWORD = "Birke-Sturm-Hafen-52!";

// #376: `/auth/v1/recover` is directly reachable with the public anon key. Whoever sets `redirect_to` there for a foreign address
// brings nothing into the mail's link: it carries only the real token and leads to the new password.
test("Die Reset-Mail übernimmt nichts aus redirect_to", async ({ account }) => {
  const { url: supabaseUrl, anonKey } = localSupabase();
  const anon = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const { error } = await anon.auth.resetPasswordForEmail(account.email, {
      redirectTo: `${stackSiteUrl()}/auth/callback?token_hash=fremd&type=recovery&next=/chats/new`,
    });
    expect(error).toBeNull();
    const mail = await waitForMail(account.email);
    const { mail: link } = callbackLink(mail.html);
    expect(link.searchParams.getAll("token_hash")).toHaveLength(1);
    expect(link.searchParams.get("next")).toBe("/reset-password/update");
    expect(link.hash).toBe("");
    expect(mail.html).not.toContain("fremd");
  } finally {
    await deleteMailsFor(account.email);
  }
});

test("Passwort-Reset über die Mail: Link der Vorlage, neues Passwort, alte Zugangsdaten ungültig", async ({
  page,
  account,
}) => {
  try {
    await page.goto("/reset-password");
    await page.locator("#reset-email").fill(account.email);
    await page.getByRole("button", { name: /Send link/ }).click();
    // The interface confirms neutrally whether the address exists or not.
    await expect(page.getByText(account.email)).toBeVisible({ timeout: 20_000 });

    // The mail a human would get.
    const mail = await waitForMail(account.email);
    expect(mail.subject).toBe("Reset your PromptPrinter password");
    expect(mail.html).toContain('lang="en"');

    // The link runs through the app's /auth/callback (not through Supabase's /verify), carries the fixed `next`, the token and the right type.
    const { mail: url, onTestServer: link } = callbackLink(mail.html);
    expect(url.searchParams.get("next")).toBe("/reset-password/update");
    expect(url.searchParams.get("type")).toBe("recovery");
    expect(url.searchParams.get("token_hash")).toBeTruthy();

    // The link leads to the page for the new password, with a valid reset session.
    await page.goto(link);
    await expect(page).toHaveURL(/\/reset-password\/update/, { timeout: 30_000 });
    await page.locator("#new-password").fill(NEW_PASSWORD);
    await page.locator("#confirm-password").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page).toHaveURL(/\/chats\/new/, { timeout: 30_000 });

    // The new password applies, the old one doesn't any more.
    const { url: supabaseUrl, anonKey } = localSupabase();
    const anon = () => createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const withNew = await anon().auth.signInWithPassword({ email: account.email, password: NEW_PASSWORD });
    expect(withNew.error, "Anmeldung mit dem neuen Passwort").toBeNull();
    const withOld = await anon().auth.signInWithPassword({ email: account.email, password: account.password });
    expect(withOld.error, "das alte Passwort muss ungültig sein").not.toBeNull();

    // A reset link is valid only once: a second visit doesn't lead into the account.
    await page.context().clearCookies();
    await page.goto(link);
    await expect(page).toHaveURL(/\/login\?error=auth_callback_failed/, { timeout: 30_000 });
  } finally {
    await deleteMailsFor(account.email);
  }
});
