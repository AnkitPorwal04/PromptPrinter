import { test, expect, type Page } from "@playwright/test";

// The prompting guide in the browser. The public website's header lies fixed above the page (64 px) and its water edge hangs 18
// px lower: nothing of a chapter's head may lie under it, on loading, after a click in the sidebar, through "Next" and after an
// anchor jump; on the phone also nothing under the "Contents" bar. Only a real browser measures that (Next scrolls itself after a change).

const HEADER_AND_WATER = 64 + 18;
/** Visible air between header and first line. */
const AIR = 24;

/** Top edge of the topmost part in the chapter head: line "Chapter …", title or Finn's scene. */
const headTop = (page: Page) =>
  page.locator("#main-content header").evaluate((header) =>
    Math.min(...[...header.querySelectorAll("p, h1, img")].map((node) => node.getBoundingClientRect().top))
  );

const top = (page: Page, selector: string) =>
  page.locator(selector).evaluate((node) => node.getBoundingClientRect().top);

/** Waits until the (smooth) scrolling stands still. */
async function settle(page: Page) {
  await page.waitForFunction(
    () =>
      new Promise<boolean>((resolve) => {
        let last = window.scrollY;
        let same = 0;
        const frame = () => {
          same = window.scrollY === last ? same + 1 : 0;
          last = window.scrollY;
          if (same > 20) resolve(true);
          else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      })
  );
}

const scrollTo = (page: Page, y: number) =>
  page.evaluate((position) => window.scrollTo({ top: position, behavior: "instant" }), y);

test("der Kapitelkopf liegt immer unter dem Kopf der Website, die Seitenleiste am linken Rand", async ({ page }) => {
  await page.goto("/prompt-engineering/how-models-read");
  const sidebar = page.getByRole("complementary", { name: "Guide contents" });
  expect((await sidebar.boundingBox())?.x).toBe(0);
  expect(await headTop(page)).toBeGreaterThanOrEqual(HEADER_AND_WATER + AIR);

  // A remainder of the scroll position must not stay, even if the page was scrolled only little.
  for (const [from, chapter] of [
    [90, "Anatomy of a prompt"],
    [1500, "Teaching with examples"],
  ] as const) {
    await scrollTo(page, from);
    await sidebar.getByRole("link", { name: chapter, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: chapter })).toBeVisible();
    await settle(page);
    expect(await headTop(page), `${chapter} nach Klick bei ${from}`).toBeGreaterThanOrEqual(HEADER_AND_WATER + AIR);
  }

  await scrollTo(page, 100_000);
  await page.getByRole("navigation", { name: "More chapters" }).getByRole("link", { name: /^Next/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Letting the model think" })).toBeVisible();
  await settle(page);
  expect(await headTop(page), "nach Next").toBeGreaterThanOrEqual(HEADER_AND_WATER + AIR);
});

test("ein Ankersprung landet unter dem Kopf, auch in ein anderes Kapitel", async ({ page }) => {
  await page.goto("/prompt-engineering/how-models-read#gaps");
  await settle(page);
  expect(await top(page, "h2#gaps")).toBeGreaterThanOrEqual(HEADER_AND_WATER + AIR);

  const sidebar = page.getByRole("complementary", { name: "Guide contents" });
  await sidebar.getByLabel("Sections of Anatomy of a prompt").click();
  await sidebar.getByRole("link", { name: "Limits", exact: true }).click();
  await page.waitForURL("**/prompt-engineering/anatomy#limits");
  await settle(page);
  expect(await top(page, "h2#limits")).toBeGreaterThanOrEqual(HEADER_AND_WATER + AIR);
});

test("die Seitenleiste klappt zu, der Text rückt mittig, und sie bleibt beim Wechsel zu", async ({ page }) => {
  await page.goto("/prompt-engineering/how-models-read");
  const sidebar = page.getByRole("complementary", { name: "Guide contents" });
  const toggle = sidebar.getByRole("button", { name: "Contents" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(sidebar.getByRole("navigation", { name: "Prompting guide" })).toBeHidden();
  expect((await sidebar.boundingBox())?.width).toBeLessThan(80);

  await scrollTo(page, 100_000);
  await page.getByRole("navigation", { name: "More chapters" }).getByRole("link", { name: /^Next/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Anatomy of a prompt" })).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test.describe("am Handy", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("nichts liegt unter dem Balken Contents", async ({ page }) => {
    const bar = page.locator("summary", { hasText: "Contents" });
    const barBottom = () => bar.evaluate((node) => node.closest("div")!.getBoundingClientRect().bottom);

    await page.goto("/prompt-engineering/how-models-read");
    expect(await headTop(page)).toBeGreaterThanOrEqual((await barBottom()) + 8);

    await page.goto("/prompt-engineering/how-models-read#gaps");
    await settle(page);
    expect(await top(page, "h2#gaps")).toBeGreaterThanOrEqual((await barBottom()) + 8);

    // A chapter change lands right at the top, not with the head at the bar.
    await page.goto("/prompt-engineering/how-models-read");
    await scrollTo(page, 100_000);
    await page.getByRole("navigation", { name: "More chapters" }).getByRole("link", { name: /^Next/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Anatomy of a prompt" })).toBeVisible();
    await settle(page);
    expect(await headTop(page), "nach Next").toBeGreaterThanOrEqual((await barBottom()) + AIR);

    // From the bar into a section of another chapter.
    await page.goto("/prompt-engineering/how-models-read");
    await bar.click();
    const menu = page.locator("details", { has: bar });
    await menu.getByLabel("Sections of Anatomy of a prompt").click();
    await menu.getByRole("link", { name: "Limits", exact: true }).click();
    await page.waitForURL("**/prompt-engineering/anatomy#limits");
    await settle(page);
    expect(await top(page, "h2#limits")).toBeGreaterThanOrEqual((await barBottom()) + 8);
  });
});
