import { test, expect } from "@playwright/test";
import { translateAuthError } from "../src/shared/lib/auth-errors";
import { TEST_PASSWORD, adminClient, pinAppToGerman, removeAccountByEmail, uniqueEmail } from "./support/fixtures";

// Sign up, sign out, sign in: the way every new user goes first, and the only test that operates the forms themselves. All other
// tests sign in through the same route (support/fixtures.ts, signIn), without clicking through it every time.

test("Registrieren, Abmelden und wieder Anmelden über die Formulare", async ({ page }) => {
  const email = uniqueEmail("signup");
  // The forms are English, the chat afterwards is checked in German (support/fixtures.ts).
  await pinAppToGerman(page.context());
  try {
    await page.goto("/signup");
    await page.locator("#signup-email").fill(email);
    await page.locator("#signup-password").fill(TEST_PASSWORD);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Create account" }).click();

    // Locally without a confirmation mail (supabase/config.toml): the session stands at once, and after the short greeting the new account lands in the first chat.
    await expect(page).toHaveURL(/\/chats\/new/, { timeout: 30_000 });
    await expect(page.getByLabel("Nachricht an Finn")).toBeVisible();

    // The account really exists, with profile (the trigger handle_new_user ran).
    const admin = adminClient();
    const { data: users } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
    const created = users?.users.find((u) => u.email === email);
    expect(created, "Konto in auth.users").toBeTruthy();
    const { data: profile } = await admin.from("profiles").select("id").eq("id", created!.id).maybeSingle();
    expect(profile, "Profil-Zeile (handle_new_user)").toBeTruthy();

    // Sign out through the account menu.
    await page.getByRole("button", { name: "Kontomenü" }).click();
    await page.getByRole("button", { name: "Abmelden" }).click();
    await expect(page).toHaveURL(/\/($|login)/, { timeout: 20_000 });

    // Without a session the app is closed.
    await page.goto("/chats/new");
    await expect(page).toHaveURL(/\/login/);

    // Sign in with the same credentials.
    await page.locator("#login-email").fill(email);
    await page.locator("#login-password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/chats\/new/, { timeout: 30_000 });
  } finally {
    await removeAccountByEmail(email);
  }
});

test("ein präparierter next-Wert führt nach dem Anmelden nicht von der Seite weg", async ({ page, baseURL }) => {
  const email = uniqueEmail("next");
  const admin = adminClient();
  await admin.auth.admin.createUser({ email, password: TEST_PASSWORD, email_confirm: true });
  try {
    // %09 arrives as a real tab, the browser's URL parser strips it: "/\t/host" would be "//host".
    await page.goto("/login?next=/%09/example.invalid");
    await page.locator("#login-email").fill(email);
    await page.locator("#login-password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/chats\/new/, { timeout: 30_000 });
    expect(new URL(page.url()).origin).toBe(new URL(baseURL!).origin);
  } finally {
    await removeAccountByEmail(email);
  }
});

test("ein falsches Passwort wird abgewiesen, ohne zu verraten, was genau falsch war", async ({ page }) => {
  await page.goto("/login");
  await page.locator("#login-email").fill(uniqueEmail("nobody"));
  await page.locator("#login-password").fill("Falsches-Passwort-123!");
  await page.getByRole("button", { name: "Sign in" }).click();
  // Only in the form: Next itself appends an invisible role="alert" for route changes.
  const alert = page.locator("form").getByRole("alert");
  await expect(alert).toBeVisible();
  // The same sentence for every wrong combination, from the same translation as the route.
  await expect(alert).toContainText(translateAuthError("Invalid login credentials"));
  await expect(page).toHaveURL(/\/login/);
});

test("ein naheliegendes Passwort kommt bei der Registrierung nicht durch (Schranke im Server)", async ({
  request,
}) => {
  const email = uniqueEmail("weak");
  try {
    const res = await request.post("/api/auth", {
      data: { action: "sign-up", email, password: "passwort123" },
    });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ kind: "weak-password" });
    // And no account was created.
    const { data } = await adminClient().auth.admin.listUsers({ page: 1, perPage: 200 });
    expect(data?.users.some((u) => u.email === email)).toBe(false);
  } finally {
    await removeAccountByEmail(email);
  }
});
