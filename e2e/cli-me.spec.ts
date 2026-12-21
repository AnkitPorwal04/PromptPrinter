import { test, expect, adminClient, makeAdmin } from "./support/fixtures";
import { E2E_ORIGIN } from "./support/env";

// What the terminal learns about the account at start (api/cli/me), against the local stack: with a real session from the device-code sign-in, a real RLS query and the real auth server.

test.describe("Konto aus Sicht des Terminals", () => {
  test("nennt Konto, Plan und Key, und ohne gültige Sitzung nichts", async ({ signedIn: { page, account }, request: cli }) => {
    const device = await (await cli.post("/api/cli/device", { data: { clientName: "e2e-me" } })).json();
    const approved = await page.request.post("/api/cli/approve", {
      headers: { origin: E2E_ORIGIN },
      data: { userCode: device.userCode, action: "approve" },
    });
    expect(approved.status(), await approved.text()).toBe(200);
    const claimed = await (await cli.post("/api/cli/token", { data: { deviceCode: device.deviceCode } })).json();
    const headers = { authorization: `Bearer ${claimed.session.access_token}` };

    const free = await cli.get("/api/cli/me", { headers });
    expect(free.status(), await free.text()).toBe(200);
    expect(await free.json()).toEqual({
      email: account.email,
      plan: "free",
      hasOwnKey: false,
      // In the free allowance (server/free-trial.ts) a fresh account needs no key yet.
      needsOwnKey: false,
      freePromptsLeft: 3,
      needsConsent: false,
    });

    // An old row with plan = 'pro' is Free (shared/lib/plans.ts): the same free allowance, no server key without limit.
    const { error: oldPro } = await adminClient().from("profiles").update({ plan: "pro" }).eq("id", account.id);
    expect(oldPro).toBeNull();
    expect(await (await cli.get("/api/cli/me", { headers })).json()).toEqual({
      email: account.email,
      plan: "free",
      hasOwnKey: false,
      needsOwnKey: false,
      freePromptsLeft: 3,
      needsConsent: false,
    });

    // An admin runs without limit on the server key: no free allowance, never a key needed.
    await makeAdmin(account);
    const admin = await (await cli.get("/api/cli/me", { headers })).json();
    expect(admin).toMatchObject({ plan: "free", needsOwnKey: false });
    expect(admin).not.toHaveProperty("freePromptsLeft");

    // The page's cookie doesn't apply here: the route is only for the terminal.
    expect((await page.request.get("/api/cli/me")).status()).toBe(401);
    expect((await cli.get("/api/cli/me", { headers: { authorization: "Bearer kaputt" } })).status()).toBe(401);

    // A deleted account is out at once, even if the token hasn't expired yet.
    const { error } = await adminClient().auth.admin.deleteUser(account.id);
    expect(error).toBeNull();
    expect((await cli.get("/api/cli/me", { headers })).status()).toBe(401);
  });
});
