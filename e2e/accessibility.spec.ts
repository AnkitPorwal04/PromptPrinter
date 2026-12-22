import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "@playwright/test";
import { adminClient, test, expect } from "./support/fixtures";

// Accessibility in the real browser: axe on one page of every kind, on the phone and at the desk, plus what axe cannot see, the
// keyboard in the mobile menu. What axe cannot judge (is the text understandable, is the order sensible) stays a matter for people.

const AXE = readFileSync(createRequire(__filename).resolve("axe-core/axe.min.js"), "utf8");
const RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const WIDTHS = [320, 1280];

type Violation = { id: string; nodes: { target: unknown[] }[] };
type AxeWindow = { axe: { run: (root: Document, options: object) => Promise<{ violations: Violation[] }> } };

/** Every violation as "rule: element", an empty list if the page is clean. */
async function violations(page: Page): Promise<string[]> {
  // Through the debugging protocol and not as a <script>, the page's policy would block that.
  await page.evaluate(AXE);
  return page.evaluate(async (tags) => {
    // A text that is still fading in has less contrast than the finished page.
    await Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished));
    const { violations: found } = await (window as unknown as AxeWindow).axe.run(document, { runOnly: tags });
    return found.flatMap((v) => v.nodes.map((node) => `${v.id}: ${node.target.join(" ")}`));
  }, RULES);
}

async function expectAccessible(page: Page, path: string) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("main")).toHaveCount(1);
    expect(await violations(page), `${path} bei ${width} Pixel`).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} scrollt bei ${width} Pixel seitwärts`).toBeLessThanOrEqual(0);
  }
}

test.describe("Barrierefreiheit", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  for (const path of [
    "/",
    "/terminal",
    "/docs/self-hosting",
    "/compare/ask-chatgpt-or-claude-directly",
    "/prompt-engineering/anatomy",
    "/contact",
    "/login",
    "/signup",
    "/diese-seite-gibt-es-nicht",
    "/compare/diesen-vergleich-gibt-es-nicht",
  ]) {
    test(`${path} ohne Verstoss, schmal und breit`, async ({ page }) => {
      await expectAccessible(page, path);
    });
  }

  test("die App-Seiten ohne Verstoss, schmal und breit", async ({ signedIn: { page, account } }) => {
    test.setTimeout(180_000);
    // With content: cards, lists and the project's rail only exist then.
    const own = { user_id: account.id };
    const project = await adminClient().from("projects").insert({ ...own, name: "Umzug", idea: "Ein Umzug" }).select("id").single();
    expect(project.error).toBeNull();
    const id = project.data!.id as string;
    const saved = await adminClient()
      .from("saved_prompts")
      .insert({ ...own, project_id: id, outputs: { title: "Einladung", prompt: "Schreibe eine Einladung zu [Anlass]" } });
    expect(saved.error).toBeNull();

    for (const path of [
      "/chats/new",
      "/projects",
      `/projects/${id}`,
      `/projects/${id}/results`,
      `/projects/${id}/chats/new`,
      "/prompts",
      "/settings",
      "/usage",
    ]) {
      await expectAccessible(page, path);
    }
  });

  test("Handy-Menü mit der Tastatur: Tab bleibt darin, Escape schliesst es", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/");
    const toggle = page.getByRole("button", { name: "Open menu" });
    // The dev server hydrates late on the first call: only an open sheet proves that the button works.
    await expect(async () => {
      await toggle.focus();
      await page.keyboard.press("Enter");
      await expect(page.locator("#mobile-menu")).toBeVisible({ timeout: 1000 });
    }).toPass();

    const inMenu = () =>
      page.evaluate(() => document.activeElement?.closest("#mobile-menu, button[aria-controls='mobile-menu']") !== null);
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press("Tab");
      expect(await inMenu(), `nach ${i + 1} Mal Tab`).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(page.locator("#mobile-menu")).toBeHidden();
    await expect(toggle).toBeFocused();
  });

  test("der Knopf \"Show password\" zeigt den Fokus, hell und dunkel", async ({ page }) => {
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto("/login");
      const button = page.getByRole("button", { name: "Show password" });
      const ring = () => button.evaluate((el) => getComputedStyle(el).boxShadow);
      expect(await ring(), `${colorScheme}, ohne Fokus`).toBe("none");
      // With the Tab key, a focus set by script does not always count as :focus-visible.
      await page.locator("input[type=password]").focus();
      await page.keyboard.press("Tab");
      await expect(button).toBeFocused();
      await expect.poll(ring, { message: `${colorScheme}, mit Fokus` }).not.toBe("none");
    }
  });

  test("ein breiter Befehl ist auf dem Handy mit der Tastatur erreichbar", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/docs/self-hosting");
    const wide = page.locator("pre").filter({ hasText: "git clone" }).first();
    await wide.focus();
    await expect(wide).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => wide.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  });
});
