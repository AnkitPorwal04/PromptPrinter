import { defineConfig, devices } from "@playwright/test";
import { E2E_PROD_ORIGIN, E2E_PROD_PORT, prodServerEnv } from "./e2e/support/env";

// Browser test against the production build (#220): `next build` and `next start` with NODE_ENV=production, so with the content
// security policy without 'unsafe-eval', the required variables from env.ts and the static pages that the smoke tests' dev
// server (playwright.config.ts) never delivers. What is checked and why it is a run of its own: docs/SETUP.md, "Browser test against the production build".
//
// Locally: `supabase start`, then `npm run test:e2e:prod`. The run builds itself (a few minutes) and overwrites .next: a running dev server in the same folder must be stopped first.
// CI:      .github/workflows/e2e-prod.yml.

export default defineConfig({
  testDir: "./e2e/prod",
  testMatch: "**/*.spec.ts",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: E2E_PROD_ORIGIN,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "prod", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // The build reads NEXT_PUBLIC_* at build time: it must run with the same environment as the server. Whoever only repeats the test
    // and changed nothing in the source saves the minutes with E2E_PROD_SKIP_BUILD=1 (the last build applies).
    command: `${process.env.E2E_PROD_SKIP_BUILD ? "" : "npm run build && "}npm run start -- --port ${E2E_PROD_PORT}`,
    url: E2E_PROD_ORIGIN,
    // Like playwright.config.ts: never take over a running server, it would run with another environment.
    reuseExistingServer: false,
    timeout: 600_000,
    env: prodServerEnv(),
    stdout: "pipe",
    stderr: "pipe",
  },
});
