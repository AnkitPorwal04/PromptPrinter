import { test, expect } from "@playwright/test";
import { localSupabase } from "./support/env";

// That the tests' server really is the tests' server: local database, no foreign services, the right pages answer.
// The yardstick for "no foreign services" is the values that can stand in `.env.local` on a developer machine (Supabase project,
// Z.ai key, Turnstile). Next loads this file additionally; that the empty values from e2e/support/env.ts beat it is proven not by
// the variables that don't exist anyway but by those that do. That no real model call takes place is proven by chat.spec.ts (the stub mode's demo answer).

test("die Browser-Seite spricht mit dem lokalen Supabase, nicht mit einem fremden", async ({ page }) => {
  await page.goto("/login");
  const { url } = localSupabase();
  expect(url).toMatch(/^http:\/\/(127\.0\.0\.1|localhost)/);

  // NEXT_PUBLIC_* values stand in the shipped bundle. If one pointed to a hosted project, all following tests would create accounts there.
  const html = await page.content();
  expect(html).not.toMatch(/\.supabase\.co/);
  const requested = await page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .map((r) => r.name)
      .join("\n")
  );
  expect(requested).not.toMatch(/\.supabase\.co/);
});

test("Turnstile ist aus, auch wenn .env.local einen Site-Key trägt", async ({ page }) => {
  await page.goto("/login");
  // With NEXT_PUBLIC_TURNSTILE_SITE_KEY set the page loads the script from Cloudflare and shows the human check. The test creates accounts and can't solve a check.
  await expect(page.locator('script[src*="challenges.cloudflare.com"]')).toHaveCount(0);
  const requested = await page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .map((r) => r.name)
      .join("\n")
  );
  expect(requested).not.toMatch(/cloudflare\.com/);
});

test("ohne Upstash meldet /api/health 'degraded' (die Konfiguration ist absichtlich unvollständig)", async ({
  request,
}) => {
  const health = await request.get("/api/health");
  expect(health.status()).toBe(503);
  expect(await health.json()).toEqual({ status: "degraded" });
});

test("öffentliche Seiten antworten, Unbekanntes ist ein 404", async ({ page, request }) => {
  const landing = await page.goto("/");
  expect(landing?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  const openSource = await request.get("/open-source");
  expect(openSource.status()).toBe(200);

  // The old pricing page redirects permanently (next.config.ts) instead of answering with 404.
  const pricing = await request.get("/pricing", { maxRedirects: 0 });
  expect(pricing.status()).toBe(308);
  expect(pricing.headers()["location"]).toMatch(/\/open-source$/);

  const missing = await request.get("/gibt-es-nicht");
  expect(missing.status()).toBe(404);
});

test("ohne Anmeldung führt die App auf die Anmeldung", async ({ page }) => {
  await page.goto("/chats/new");
  await expect(page).toHaveURL(/\/login/);
});
