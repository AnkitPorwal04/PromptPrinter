import { randomInt, randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { test, expect } from "./support/fixtures";
import { RESEND_FAIL_MARKER } from "./support/fakes.cjs";
import { outboundRequests } from "./support/outbound";
import { LEGAL } from "../src/shared/lib/legal";

// The contact form on /contact up to sending: the check in the browser, the route with rate limit and schema and the request to
// Resend, which the stand-in answers (support/fakes.cjs). No mail leaves the test.

type Mail = { from: string; to: string[]; reply_to?: string; subject: string; text: string };

const mails = () => outboundRequests("api.resend.com").map((r) => JSON.parse(r.body) as Mail);

async function openForm(page: Page) {
  // An address of its own per test: the rate limit counts per address (five messages per hour).
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.9.${randomInt(256)}.${randomInt(1, 255)}` });
  await page.goto("/contact");
  const topic = page.getByRole("combobox", { name: "What is it about?" });
  // The hint for the report appears only through the page's state: what was entered before doesn't count.
  await expect(async () => {
    await topic.selectOption("question");
    await topic.selectOption("report");
    await expect(page.getByRole("note")).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  return {
    topic,
    name: page.getByRole("textbox", { name: /^Name/ }),
    email: page.getByRole("textbox", { name: "Email" }),
    message: page.getByRole("textbox", { name: "Your message" }),
    send: page.getByRole("button", { name: "Send message" }),
    problem: page.getByRole("alert").filter({ hasText: /\S/ }),
  };
}

test.describe("Kontaktformular", () => {
  test("unvollständige Angaben werden benannt, und nichts geht an den Server", async ({ page }) => {
    const form = await openForm(page);
    const requests: string[] = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/api/contact")) requests.push(r.method());
    });

    await form.email.fill("keine-adresse");
    await form.message.fill("Das ist lang genug, die Adresse aber nicht.");
    await form.send.click();
    await expect(form.problem).toContainText("valid email address");

    await form.email.fill("anna@example.test");
    await form.message.fill("kurz");
    await form.send.click();
    await expect(form.problem).toContainText("at least 10");
    expect(requests).toEqual([]);
  });

  test("eine Meldung kommt an: eine Mail an den Betreiber, eine Bestätigung an den Absender", async ({ page }) => {
    const form = await openForm(page);
    const email = `e2e-kontakt-${randomUUID().slice(0, 8)}@example.test`;
    const message = "Unter /shared/beispiel steht ein Inhalt, den ich melden möchte.";

    await form.name.fill("Anna Beispiel");
    await form.email.fill(email);
    await form.topic.selectOption("report");
    await form.message.fill(message);
    await form.send.click();

    await expect(page.getByRole("status").filter({ hasText: "Received, thank you." })).toContainText(email);

    const report = mails().filter((mail) => mail.reply_to === email);
    expect(report).toHaveLength(1);
    expect(report[0]).toMatchObject({ to: [LEGAL.email], subject: "Contact: Report illegal content" });
    expect(report[0].text).toContain(message);
    expect(report[0].text).toContain(`Anna Beispiel <${email}>`);
    const confirmation = mails().filter((mail) => mail.to.includes(email));
    expect(confirmation).toHaveLength(1);
    expect(confirmation[0].subject).toBe("Your report has been received");
    expect(confirmation[0].text).not.toContain(message);
  });

  test("nimmt Resend die Mail nicht an, sagt das Formular es und nennt die Adresse", async ({ page }) => {
    const form = await openForm(page);
    const message = `${RESEND_FAIL_MARKER}: diese Nachricht lehnt der Versand ab.`;

    await form.email.fill("anna@example.test");
    await form.topic.selectOption("idea");
    await form.message.fill(message);
    await form.send.click();

    await expect(form.problem).toContainText("couldn't be sent");
    await expect(form.problem).toContainText(LEGAL.email);
    await expect(page.getByText("Received, thank you.")).toHaveCount(0);
    // The message stays in the field so it isn't lost.
    await expect(form.message).toHaveValue(message);
  });
});
