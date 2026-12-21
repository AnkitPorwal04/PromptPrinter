import { createServerClient } from "@supabase/ssr";
import { test, expect, type Page, type Response } from "@playwright/test";
import { createAccount, makeAdmin, removeAccount, type Account } from "../support/fixtures";
import { E2E_PROD_ORIGIN, localSupabase } from "../support/env";

// The production build in the browser (#220): `next build` and `next start`, NODE_ENV=production. What the smoke tests under e2e/
// can't see, because the dev server runs there: the content security policy without 'unsafe-eval', the nonce of the app pages, the
// static pages with the policy without nonce, and what happens when one of these policies blocks Next's hydration scripts ("React
// never hydrated", visible as an empty page, csp.ts). Every test listens for `securitypolicyviolation` and for console errors and fails on each one.

type Watch = {
  /** Console errors and errors of the page, in the order they came. */
  problems: string[];
  /** Violations of the policy, as the browser reports them. */
  violations: () => Promise<string[]>;
};

// One exception, and it exists only on http: the policy carries `upgrade-insecure-requests`. The production build prefetches
// links, and the prefetch of an app page is redirected to /login without a session; the browser switches the redirect's target to
// https, and on localhost no TLS server answers. On the real https address there is no such switch. Only exactly this form is excepted: https on the tests' host, TLS error.
const HTTPS_TWIN = E2E_PROD_ORIGIN.replace("http:", "https:");
const isUpgradedPrefetch = (url: string, error: string | undefined) =>
  url.startsWith(HTTPS_TWIN) && error?.includes("ERR_SSL_PROTOCOL_ERROR") === true;

// A second exception: Next prefetches the signed-in app's links (requests with `_rsc=`) and aborts a prefetch as soon as a newer
// one replaces it or the page changes. The browser reports that as ERR_ABORTED without anything being broken. Excepted are only
// aborted prefetches of the same server; every other abort stays a finding.
const isAbortedPrefetch = (url: string, error: string | undefined) =>
  url.startsWith(E2E_PROD_ORIGIN) && url.includes("_rsc=") && error === "net::ERR_ABORTED";

/**
 * Call before the first `goto`: the init-script listener must be there before the document. `expectedMissing` is the address of a
 * page that is meant to be a 404: Chrome then reports its own document as a console error "Failed to load resource", and that is no anomaly here.
 */
async function watch(page: Page, expectedMissing?: string): Promise<Watch> {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (expectedMissing && message.location().url === expectedMissing && message.text().includes("404")) return;
    if (isUpgradedPrefetch(message.location().url, message.text())) return;
    problems.push(`Konsole: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`Seitenfehler: ${error.message}`));
  page.on("requestfailed", (request) => {
    const error = request.failure()?.errorText;
    if (isUpgradedPrefetch(request.url(), error) || isAbortedPrefetch(request.url(), error)) return;
    problems.push(`Anfrage fehlgeschlagen: ${request.url()} (${error})`);
  });

  // No exception for /_vercel/…: Vercel Speed Insights loads only on Vercel (shared/providers/site-speed-insights.tsx). If a page
  // under `next start` asks for it anyway, that is a 404 with a console error and thus a finding.

  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __cspViolations: string[] }).__cspViolations = seen;
    document.addEventListener("securitypolicyviolation", (event) => {
      seen.push(`${event.violatedDirective} (${event.blockedURI || "inline"}) ${event.sample}`.trim());
    });
  });

  return {
    problems,
    violations: () =>
      page.evaluate(() => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? []),
  };
}

function cspOf(response: Response | null): string {
  const csp = response?.headers()["content-security-policy"];
  expect(csp, "Antwort ohne Content-Security-Policy").toBeTruthy();
  return csp!;
}

/** The directive `name` from a policy, without the name. */
function directive(csp: string, name: string): string {
  const found = csp.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name} `));
  expect(found, `Direktive ${name} fehlt in: ${csp}`).toBeTruthy();
  return found!.slice(name.length + 1);
}

/** What holds in both policies; above all: production has no 'unsafe-eval'. */
function expectBaseline(csp: string) {
  const script = directive(csp, "script-src");
  expect(script).not.toContain("'unsafe-eval'");
  expect(script).toContain("'self'");
  expect(directive(csp, "script-src-attr")).toBe("'none'");
  expect(directive(csp, "object-src")).toBe("'none'");
  expect(directive(csp, "frame-ancestors")).toBe("'none'");
}

/** Nothing blocked, nothing in the console. */
async function expectClean(seen: Watch) {
  expect(await seen.violations(), "Verstöße gegen die Content-Security-Policy").toEqual([]);
  expect(seen.problems, "Fehler in der Konsole der Seite").toEqual([]);
}

/** The client bundle runs (Next sets `window.next` as soon as it starts). */
async function expectClientBundle(page: Page) {
  await expect
    .poll(() => page.evaluate(() => typeof (window as unknown as { next?: unknown }).next), { timeout: 15_000 })
    .toBe("object");
}

/** No cookie-banner detour: the session of a fresh account, as @supabase/ssr writes it into the cookies. */
async function sessionCookies(account: Account): Promise<{ name: string; value: string }[]> {
  const { url, anonKey } = localSupabase();
  const written = new Map<string, string>();
  const client = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => [],
      setAll: (cookies) => {
        for (const cookie of cookies) written.set(cookie.name, cookie.value);
      },
    },
  });
  const { error } = await client.auth.signInWithPassword({ email: account.email, password: account.password });
  if (error) throw new Error(`E2E: Anmeldung am lokalen Stack fehlgeschlagen: ${error.message}`);
  // The storage writes after signing in, not during it.
  await expect.poll(() => written.size, { message: "keine Sitzungs-Cookies geschrieben" }).toBeGreaterThan(0);
  return [...written].map(([name, value]) => ({ name, value }));
}

// The German addresses from before the switch to English redirect permanently, also in the production build (the redirects stand
// in next.config.ts and run before the proxy). The query comes along.
test.describe("Alte deutsche Adressen", () => {
  for (const [from, to] of [
    ["/kontakt", "/contact"],
    ["/datenschutz", "/privacy"],
    ["/docs/erste-schritte", "/docs/getting-started"],
    ["/geteilt/abc", "/shared/abc"],
    ["/login/zweiter-faktor?next=%2Fcli", "/login/second-factor?next=%2Fcli"],
  ]) {
    test(`${from} leitet dauerhaft auf ${to}`, async ({ request }) => {
      const response = await request.get(from, { maxRedirects: 0 });
      expect(response.status()).toBe(308);
      expect(response.headers()["location"]).toBe(to);
    });
  }
});

// Pages without sign-in. The 404 page belongs to them: it is static and once got the wrong policy.
const PUBLIC_PAGES: { path: string; status: number }[] = [
  { path: "/", status: 200 },
  { path: "/login", status: 200 },
  { path: "/signup", status: 200 },
  { path: "/reset-password", status: 200 },
  { path: "/open-source", status: 200 },
  { path: "/docs", status: 200 },
  { path: "/skill", status: 200 },
  { path: "/compare", status: 200 },
  { path: "/about", status: 200 },
  { path: "/gibt-es-nicht", status: 404 },
];

test.describe("Öffentliche Seiten im Produktionsaufbau", () => {
  for (const { path, status } of PUBLIC_PAGES) {
    test(`${path}: statische Policy, nichts blockiert, Seite hydriert`, async ({ page }) => {
      const seen = await watch(page, status === 404 ? `${E2E_PROD_ORIGIN}${path}` : undefined);
      const response = await page.goto(path);
      expect(response?.status()).toBe(status);

      // Static pages get no nonce, but 'unsafe-inline' (csp.ts, buildStaticCsp).
      const csp = cspOf(response);
      expectBaseline(csp);
      const script = directive(csp, "script-src");
      expect(script).toContain("'unsafe-inline'");
      expect(script).not.toContain("'nonce-");

      const headers = response!.headers();
      expect(headers["strict-transport-security"]).toContain("max-age=63072000");
      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect(headers["x-frame-options"]).toBe("DENY");

      await expectClientBundle(page);
      await page.waitForLoadState("networkidle");
      await expectClean(seen);
    });
  }

  // Hydration means: a click works. The navigation menu exists only at phone size, and it opens only when Next's scripts with the
  // page data have run (if the policy blocks them, the button stays dead).
  for (const path of ["/", "/open-source", "/docs"]) {
    test(`${path}: das Menü öffnet sich (die Seite ist hydriert)`, async ({ page }) => {
      const seen = await watch(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(path);

      const menu = page.getByRole("button", { name: "Open menu" });
      await expect(menu).toHaveAttribute("aria-expanded", "false");
      await menu.click();
      await expect(page.getByRole("button", { name: "Close menu" })).toHaveAttribute("aria-expanded", "true");
      await expectClean(seen);
    });
  }

  // The three sign-in pages stay static with 'unsafe-inline' (#238, csp.ts), and there too hydrated means: an input works.
  // Turnstile isn't checked by this run: the environment has no site key (e2e/support/env.ts).
  for (const path of ["/login", "/signup"]) {
    test(`${path}: der Knopf am Passwortfeld wirkt (die Seite ist hydriert)`, async ({ page }) => {
      const seen = await watch(page);
      await page.goto(path);

      await page.getByRole("button", { name: "Show password" }).click();
      await expect(page.getByRole("button", { name: "Hide password" })).toHaveAttribute("aria-pressed", "true");
      await expectClean(seen);
    });
  }

  // The sign-in pages come static and with a finished form: it already stands in the HTML, also with a query, instead of only after
  // hydration (features/auth/lib/location-search.ts). With `useSearchParams` only the title would stand there.
  for (const { path, field } of [
    { path: "/login", field: 'id="login-email"' },
    { path: "/signup", field: 'id="signup-email"' },
    { path: "/login/second-factor", field: 'id="mfa-code"' },
  ]) {
    test(`${path}: das Formular steht schon im statischen HTML`, async ({ request }) => {
      const response = await request.get(`${path}?next=/settings`, { maxRedirects: 0 });
      expect(response.status()).toBe(200);
      expect(response.headers()["x-nextjs-prerender"]).toBeTruthy();
      expect(await response.text()).toContain(field);
    });
  }

  test("/reset-password: das Formular prüft die Adresse im Browser (die Seite ist hydriert)", async ({ page }) => {
    const seen = await watch(page);
    await page.goto("/reset-password");

    // `a@b` passes the browser's check, but not the form's: the message comes only from the client code.
    await page.getByLabel("Email").fill("a@b");
    await page.getByRole("button", { name: "Send link" }).click();
    await expect(page.getByText("Please enter a valid email address")).toBeVisible();
    await expectClean(seen);
  });

  test("/api/health: die Pflichtvariablen sind da, der Start in Produktion ist durchgelaufen", async ({ request }) => {
    const health = await request.get("/api/health");
    expect(health.status()).toBe(200);
    expect(await health.json()).toEqual({ status: "ok" });
  });
});

test.describe("App-Seite im Produktionsaufbau", () => {
  let account: Account;

  test.beforeEach(async () => {
    account = await createAccount("prod");
    await makeAdmin(account);
  });
  test.afterEach(async () => {
    await removeAccount(account.id);
  });

  test("/chats/new: Nonce-Policy, jedes Inline-Skript trägt den Nonce, Seite hydriert, Fremdes wird blockiert", async ({
    page,
    context,
  }) => {
    // The texts below are the app's German ones: the cookie pp-locale selects them, without it the language would hang on the test account's age (server/i18n.ts, defaultLocaleFor).
    await context.addCookies([
      ...(await sessionCookies(account)).map((cookie) => ({ ...cookie, url: E2E_PROD_ORIGIN })),
      { name: "pp-locale", value: "de", url: E2E_PROD_ORIGIN },
    ]);
    const seen = await watch(page);
    const response = await page.goto("/chats/new");
    expect(page.url(), "Die Sitzung wurde nicht angenommen: Weiterleitung zur Anmeldung").toContain("/chats/new");
    expect(response?.status()).toBe(200);

    // App pages get the strict nonce and no 'unsafe-inline' (csp.ts, buildCsp).
    const csp = cspOf(response);
    expectBaseline(csp);
    const script = directive(csp, "script-src");
    const nonce = script.match(/'nonce-([^']+)'/)?.[1];
    expect(nonce, `kein Nonce in script-src: ${script}`).toBeTruthy();
    expect(script).not.toContain("'unsafe-inline'");

    // Every inline script of the page carries exactly this nonce: Next's hydration data and the next-themes script.
    const inline = await page.evaluate(() =>
      [...document.scripts].filter((s) => !s.src).map((s) => ({ nonce: s.nonce, length: s.text.length }))
    );
    expect(inline.length, "kein Inline-Skript gefunden: prüft der Test noch etwas?").toBeGreaterThan(0);
    for (const entry of inline) expect(entry.nonce).toBe(nonce);

    // Hydrated: the input reacts (the button stays locked without text and is freed with text).
    await expectClientBundle(page);
    const composer = page.getByLabel("Nachricht an Finn");
    const send = page.getByRole("button", { name: "Senden" });
    await expect(send).toBeDisabled();
    await composer.fill("Hallo Finn");
    await expect(send).toBeEnabled();

    await page.waitForLoadState("networkidle");
    await expectClean(seen);

    // Counter-check, so the listener doesn't stay silent because it sees nothing any more: an inline script WITHOUT a nonce doesn't
    // run under this policy and is reported. That is the mutation test of #220 inside the test itself.
    const ran = await page.evaluate(() => {
      const injected = document.createElement("script");
      injected.textContent = "window.__ohneNonce = true";
      document.head.append(injected);
      return Boolean((window as unknown as { __ohneNonce?: boolean }).__ohneNonce);
    });
    expect(ran, "Ein Inline-Skript ohne Nonce lief: die Policy greift nicht").toBe(false);
    await expect.poll(() => seen.violations()).toHaveLength(1);
    expect((await seen.violations())[0]).toContain("script-src");
  });
});
