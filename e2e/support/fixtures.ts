import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";
import { LOCALE_COOKIE } from "../../src/shared/i18n/locales";
import { E2E_ORIGIN, localSupabase } from "./env";

// Common building blocks of the smoke tests: a fresh account per test, signing in on the fast path, and access with admin rights
// ONLY for cleaning up and for counter-checking what the interface claims.

/** Passes weakPasswordReason() (shared/lib/password.ts): long enough, no known password, no pattern, nothing from the email address. */
export const TEST_PASSWORD = "Kiefer-Wolke-Ozean-84!";

/** The admin client of the LOCAL stack (localSupabase() refuses everything else). */
export function adminClient() {
  const { url, serviceRoleKey } = localSupabase();
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function uniqueEmail(label: string): string {
  return `e2e-${label}-${randomUUID().slice(0, 8)}@example.test`;
}

export type Account = { id: string; email: string; password: string };

export async function createAccount(label: string): Promise<Account> {
  const email = uniqueEmail(label);
  const { data, error } = await adminClient().auth.admin.createUser({
    email,
    password: TEST_PASSWORD,
    email_confirm: true,
  });
  if (error || !data.user) throw new Error(`E2E: Konto konnte nicht angelegt werden: ${error?.message}`);
  return { id: data.user.id, email, password: TEST_PASSWORD };
}

/**
 * An account without its own key chats only in the free allowance (server/free-trial.ts), and that counts turns per account and
 * per address: the suite chats from one address and would use it up quickly. Whoever wants to check the chat itself needs an
 * account that runs without limit on the server key, and that is only an admin (shared/lib/plans.ts). Set directly in the database: `is_admin` may not be changed by the account itself.
 */
export async function makeAdmin(account: Account): Promise<void> {
  const { error } = await adminClient().from("profiles").update({ is_admin: true }).eq("id", account.id);
  if (error) throw new Error(`E2E: Adminrolle konnte nicht gesetzt werden: ${error.message}`);
}

/** Cleans up; an already deleted account (the deletion test) is no error. */
export async function removeAccount(id: string): Promise<void> {
  await adminClient().auth.admin.deleteUser(id);
}

/**
 * Keeps the signed-in app in German (cookie from shared/i18n/locales.ts). The sign-in pages are English and know no language
 * choice, but the app pages' checks are written for the German dictionary (shared/i18n/messages/de.ts); without the cookie a new account would get the default language.
 */
export async function pinAppToGerman(context: BrowserContext): Promise<void> {
  await context.addCookies([{ name: LOCALE_COOKIE, value: "de", url: E2E_ORIGIN }]);
}

/**
 * Signs in through the same route as the form (/api/auth), without operating the form itself: the session cookies land in the
 * page's browser context, plus the language cookie (pinAppToGerman). auth.spec.ts checks the form once thoroughly, every other test shouldn't click through the same way each time.
 */
export async function signIn(page: Page, account: Account): Promise<void> {
  await pinAppToGerman(page.context());
  const res = await page.request.post("/api/auth", {
    // An address of its own per account: the rate limit counts per address (30 in ten minutes), the suite signs in more often.
    headers: { "x-forwarded-for": `10.0.${parseInt(account.id.slice(0, 2), 16)}.${parseInt(account.id.slice(2, 4), 16)}` },
    data: { action: "sign-in", email: account.email, password: account.password },
  });
  expect(res.status(), `Anmelden über /api/auth: ${await res.text()}`).toBe(200);
}

type Fixtures = {
  /** A fresh account, deleted after the test. */
  account: Account;
  /** A page in which this account is already signed in. */
  signedIn: { page: Page; account: Account };
};

export const test = base.extend<Fixtures>({
  account: async ({}, use, testInfo) => {
    // The account button is named after the email address, and getByRole finds partial names: no word of the test title may stand
    // in the address, or a search for the button "Senden" finds the account button too.
    const account = await createAccount(testInfo.testId.slice(-12));
    await use(account);
    await removeAccount(account.id);
  },
  signedIn: async ({ page, account }, use) => {
    await signIn(page, account);
    await use({ page, account });
  },
});

export { expect };

/** For accounts a test created itself through the interface (auth.spec.ts). */
export async function removeAccountByEmail(email: string): Promise<void> {
  const admin = adminClient();
  const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  const user = data?.users.find((u) => u.email === email);
  if (user) await admin.auth.admin.deleteUser(user.id);
}

/**
 * Sends the first message of a new chat (stub mode) and waits until the chat stands under its own address. With `file` a text
 * file hangs on it. Returns the conversation ID.
 */
export async function sendFirstMessage(
  page: Page,
  text: string,
  file?: { name: string; content: string }
): Promise<string> {
  await page.goto("/chats/new");
  if (file) {
    await page.getByTestId("attachment-input").setInputFiles({
      name: file.name,
      mimeType: "text/plain",
      buffer: Buffer.from(file.content, "utf8"),
    });
    await expect(page.getByRole("list", { name: "Anhänge" })).toContainText(file.name);
  }
  await page.getByLabel("Nachricht an Finn").fill(text);
  await page.getByRole("button", { name: "Senden" }).click();
  await expect(page.getByText("Demo-Antwort")).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/chats\/[0-9a-f-]{36}/);
  return page.url().match(/\/chats\/([0-9a-f-]{36})/)![1];
}
