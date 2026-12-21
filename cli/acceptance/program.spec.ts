import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { test, adminClient, makeAdmin, signIn } from "../support/fixtures";
import { E2E_ORIGIN } from "../support/env";
import { totpCode } from "../support/totp";

// Acceptance test with the real program: it runs as its own process against the main repo's local stack, and the code is
// confirmed on the real /cli page. The file lives with the CLI but only runs with the fixtures in e2e/, so
// acceptance/run.mjs copies it to e2e/tmp/ and deletes it afterwards. The model is the server's stub ("Demo-Antwort"), not a provider.

const BIN = process.env.PROMPTPRINTER_CLI_BIN ?? join(process.cwd(), "cli", "bin", "promptprinter.mjs");
const USER_CODE = /[BCDFGHJKLMNPQRSTVWXZ2-9]{4}-[BCDFGHJKLMNPQRSTVWXZ2-9]{4}/;

type Run = { code: number | null; out: string };

/** One folder for the session, one as working directory, and the program as a process with input via stdin. */
function program() {
  const dir = mkdtempSync(join(tmpdir(), "pp-accept-"));
  const cwd = mkdtempSync(join(tmpdir(), "pp-accept-cwd-"));
  const env = {
    ...process.env,
    PROMPTPRINTER_URL: E2E_ORIGIN,
    PROMPTPRINTER_CONFIG_DIR: dir,
    PROMPTPRINTER_LANG: "de",
    PROMPTPRINTER_NO_BROWSER: "1",
  };
  const start = (args: string[], lines: string[] = []) => {
    const child = spawn(process.execPath, [BIN, ...args], { cwd, env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.stdin.end(lines.length ? `${lines.join("\n")}\n` : "");
    const done = new Promise<Run>((resolve) => child.on("close", (code) => resolve({ code, out })));
    return { done, output: () => out };
  };
  const accessToken = () => JSON.parse(readFileSync(join(dir, "session.json"), "utf8")).access_token as string;
  const cleanup = () => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(cwd, { recursive: true, force: true });
  };
  return { start, accessToken, cleanup };
}

/** Starts `promptprinter login` and waits until the code is on screen. */
async function requestCode(start: ReturnType<typeof program>["start"]) {
  const login = start(["login"]);
  await expect.poll(() => login.output(), { timeout: 30_000 }).toMatch(USER_CODE);
  return { login, code: login.output().match(USER_CODE)![0] };
}

/** Types the code into /cli and releases the terminal, like a person would. */
async function approveInBrowser(page: Page, code: string) {
  await page.getByLabel("Code aus dem Terminal").fill(code);
  await page.getByRole("button", { name: "Weiter" }).click();
  await expect(page.getByText("(promptprinter)")).toBeVisible();
  await page.getByRole("button", { name: "Terminal anmelden" }).click();
  await expect(page.getByText("Dein Terminal ist angemeldet")).toBeVisible();
}

test("Programm: anmelden im Browser, Konto, Prompt mit Rückfrage, speichern, abmelden", async ({ signedIn: { page, account } }) => {
  test.setTimeout(180_000);
  const { start, accessToken, cleanup } = program();
  try {
    const { login, code } = await requestCode(start);
    await page.goto("/cli");
    await approveInBrowser(page, code);

    const loggedIn = await login.done;
    expect(loggedIn.code, loggedIn.out).toBe(0);
    expect(loggedIn.out).toContain("Angemeldet.");

    // A Free account without a key: the program says what is missing and where.
    const free = await start(["whoami"]).done;
    expect(free.code, free.out).toBe(0);
    expect(free.out).toContain(`Angemeldet als ${account.email}, Free, kein Key`);
    expect(free.out).toContain(`${E2E_ORIGIN}/settings`);

    const refused = await start([], ["/pp Landingpage", "/exit"]).done;
    expect(refused.out).toContain("eigenen KI-Key");

    await makeAdmin(account);
    const pro = await start([], ["/pp Bewerbungsmail für ein Praktikum", "An eine Firma in Basel", "/save bewerbung", "/copy", "/whoami", "/exit"]).done;
    expect(pro.code, pro.out).toBe(0);
    expect(pro.out).toContain("Finn:");
    expect(pro.out).toContain("Demo-Antwort");
    expect(pro.out).toContain("Free, Server-Key");
    const token = accessToken();
    expect(pro.out).not.toContain(token);

    // Both turns are in the same conversation, so they show up in the browser too.
    const { data: rows } = await adminClient().from("messages").select("role, conversation_id").eq("user_id", account.id);
    expect(rows?.filter((row) => row.role === "user")).toHaveLength(2);
    expect(new Set(rows?.map((row) => row.conversation_id)).size).toBe(1);

    const logout = await start(["logout"]).done;
    expect(logout.out).toContain("abgemeldet");
    const res = await page.request.get("/api/cli/me", { headers: { authorization: `Bearer ${token}` } });
    expect(res.status()).toBe(401);
    const gone = await start(["whoami"]).done;
    expect(gone.code).toBe(1);
  } finally {
    cleanup();
  }
});

test("Programm mit zweitem Faktor: /cli verlangt erst den Code aus der App, danach chattet das Terminal", async ({
  signedIn: { page, account },
  browser,
}) => {
  test.setTimeout(180_000);
  await makeAdmin(account);
  // Set up the factor like the settings page does: fetch the secret, confirm with a code derived from it.
  const enrolled = await page.request.post("/api/auth/mfa", { data: { action: "enroll" } });
  expect(enrolled.status(), await enrolled.text()).toBe(200);
  const { factorId, secret } = await enrolled.json();
  const activated = await page.request.post("/api/auth/mfa", { data: { action: "activate", factorId, code: totpCode(secret) } });
  expect(activated.status(), await activated.text()).toBe(200);

  // A second browser signed in with the password only: this is what you see at /cli when the terminal opens the link.
  const context = await browser.newContext({ baseURL: E2E_ORIGIN });
  const second = await context.newPage();
  await signIn(second, account);
  const { start, accessToken, cleanup } = program();
  try {
    const { login, code } = await requestCode(start);

    // Without the code from the app there is neither the page nor approval through the route.
    await second.goto("/cli");
    await expect(second).toHaveURL(/\/login\/second-factor\?next=%2Fcli/);
    await expect(second.getByRole("heading", { name: "One more step", level: 1 })).toBeVisible();
    const early = await second.request.post("/api/cli/approve", {
      headers: { origin: E2E_ORIGIN },
      data: { userCode: code, action: "approve" },
    });
    expect(early.status()).toBe(403);
    expect((await early.json()).code).toBe("aal2_required");

    await second.getByLabel("Code from the app").fill(totpCode(secret));
    await second.getByRole("button", { name: "Confirm" }).click();
    await expect(second).toHaveURL(/\/cli$/);
    await approveInBrowser(second, code);

    const loggedIn = await login.done;
    expect(loggedIn.code, loggedIn.out).toBe(0);
    expect(loggedIn.out).toContain("Angemeldet.");

    const chat = await start([], ["/pp Absage für ein Vorstellungsgespräch", "Freundlich, kurz", "/whoami", "/exit"]).done;
    expect(chat.code, chat.out).toBe(0);
    expect(chat.out).toContain("Finn:");
    expect(chat.out).toContain("Demo-Antwort");
    expect(chat.out).toContain(`Angemeldet als ${account.email}, Free, Server-Key`);
    expect(chat.out).not.toContain(accessToken());
    expect(chat.out).not.toContain(secret);

    const logout = await start(["logout"]).done;
    expect(logout.out).toContain("abgemeldet");
  } finally {
    cleanup();
    await context.close();
  }
});
