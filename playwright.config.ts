import { defineConfig, devices } from "@playwright/test";
import { E2E_ORIGIN, E2E_PORT, serverEnv } from "./e2e/support/env";

// End-to-end smoke tests. Flow, prerequisites and what is deliberately NOT checked: docs/SETUP.md, section "End-to-end tests".
//
// Locally: `supabase start`, then `npm run test:e2e`.
// CI:      .github/workflows/e2e.yml.

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  // A Next dev server compiles pages on the first call, and every test creates its own account. Generous time limits instead of flaky tests.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  // One worker: one dev server, one database stack, and tests that shouldn't take anything from each other (the rate limit in memory applies per process).
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: E2E_ORIGIN,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    // e2e/prod/ belongs to playwright.prod.config.ts (production build, own workflow).
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: ["**/mobile.spec.ts", "**/prod/**"],
    },
    // The same Chromium engine with phone size and touch: viewport errors show up this way, without keeping a second browser.
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: "**/mobile.spec.ts" },
  ],
  webServer: {
    command: `npm run dev -- --port ${E2E_PORT}`,
    url: E2E_ORIGIN,
    // Never take over a running server: the own dev server on this port would run with the real `.env.local`, not with the tests' environment.
    reuseExistingServer: false,
    timeout: 180_000,
    env: serverEnv(),
    stdout: "ignore",
    stderr: "pipe",
  },
});
