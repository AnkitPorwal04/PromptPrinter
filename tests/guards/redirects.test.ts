import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { COMPARISONS } from "@/features/marketing/lib/comparisons";
import { TASK_GUIDES } from "@/features/marketing/lib/task-guides";
import nextConfig, { GERMAN_PATHS } from "../../next.config";

// The third comparison has been renamed twice, the last time when the website became English ("type-straight-into-the-ai"). Each
// of these addresses was public and in the sitemap: without a redirect it would be a 404, and every link to it (search engines, shared links) would run into nothing.

const COMPARISON_PREFIX = "/compare/";
const TASK_PREFIX = "/tasks/";

async function redirects() {
  return (await nextConfig.redirects?.()) ?? [];
}

/** The folder under src/app that serves an address (without the groups in parentheses, which Next doesn't show). */
const PAGE_DIRS: Record<string, string> = {
  "/shared/:token": "(marketing)/shared/[token]",
  "/contact": "(marketing)/contact",
  "/about": "(marketing)/about",
  "/compare": "(marketing)/compare",
  "/tasks": "(marketing)/tasks",
  "/terms": "(marketing)/(legal)/terms",
  "/privacy": "(marketing)/(legal)/privacy",
  "/legal-notice": "(marketing)/(legal)/legal-notice",
  "/acceptable-use": "(marketing)/(legal)/acceptable-use",
  "/login/second-factor": "(auth)/login/second-factor",
};

const pageExists = (dir: string) => existsSync(join(process.cwd(), "src", "app", dir, "page.tsx"));

describe("Umleitungen in next.config.ts", () => {
  it("führt die alten Vergleichsadressen dauerhaft auf den umbenannten Vergleich", async () => {
    for (const old of ["/vergleich/direkt-im-bau-tool-prompten", "/vergleich/direkt-in-die-ki-tippen"]) {
      const entry = (await redirects()).find((redirect) => redirect.source === old);
      expect(entry, old).toMatchObject({
        destination: `${COMPARISON_PREFIX}type-straight-into-the-ai`,
        permanent: true,
      });
    }
  });

  it("jede Umleitung auf einen Vergleich zeigt auf einen, den es gibt", async () => {
    const slugs = COMPARISONS.map((comparison) => comparison.slug);
    const toComparisons = (await redirects()).filter((redirect) =>
      redirect.destination.startsWith(COMPARISON_PREFIX)
    );

    expect(toComparisons.length).toBeGreaterThan(0);
    for (const redirect of toComparisons) {
      expect(slugs, redirect.destination).toContain(redirect.destination.slice(COMPARISON_PREFIX.length));
    }
  });

  it("keine Umleitung beginnt bei einem Vergleich, der noch existiert (sonst wäre er nicht mehr erreichbar)", async () => {
    const slugs = new Set(COMPARISONS.map((comparison) => comparison.slug));

    for (const redirect of await redirects()) {
      if (!redirect.source.startsWith(COMPARISON_PREFIX)) continue;
      expect(slugs.has(redirect.source.slice(COMPARISON_PREFIX.length)), redirect.source).toBe(false);
    }
  });
});

// The website is English. The German addresses stood in search hits, mails, shared links and bookmarks: each redirects
// permanently to an English page that exists, and none stands as a folder any more (it would otherwise be unreachable behind the redirect and doubled).
describe("Umleitungen der deutschen Adressen", () => {
  it("leitet jede deutsche Adresse dauerhaft weiter", async () => {
    const all = await redirects();
    expect(GERMAN_PATHS.length).toBeGreaterThan(20);
    for (const [source, destination] of GERMAN_PATHS) {
      const entry = all.find((redirect) => redirect.source === source);
      expect(entry, source).toMatchObject({ destination, permanent: true });
    }
  });

  it("zeigt nur auf Seiten, die es gibt", () => {
    const comparisons = new Set(COMPARISONS.map((comparison) => comparison.slug));
    const tasks = new Set(TASK_GUIDES.map((guide) => guide.slug));
    for (const [, destination] of GERMAN_PATHS) {
      if (destination.startsWith(COMPARISON_PREFIX)) {
        expect(comparisons.has(destination.slice(COMPARISON_PREFIX.length)), destination).toBe(true);
      } else if (destination.startsWith(TASK_PREFIX)) {
        expect(tasks.has(destination.slice(TASK_PREFIX.length)), destination).toBe(true);
      } else if (destination.startsWith("/docs/")) {
        expect(pageExists(`(marketing)${destination}`), destination).toBe(true);
      } else {
        expect(PAGE_DIRS[destination], destination).toBeDefined();
        expect(pageExists(PAGE_DIRS[destination]), destination).toBe(true);
      }
    }
  });

  it("lässt keine deutsche Adresse als Ordner stehen", () => {
    for (const [source] of GERMAN_PATHS) {
      const segments = source.replace(":token", "[token]");
      for (const group of ["(marketing)", "(marketing)/(legal)", "(auth)", "(app)"]) {
        expect(existsSync(join(process.cwd(), "src", "app", group, segments)), `${group}${segments}`).toBe(false);
      }
    }
  });

  it("führt die Startseiten-Anker auf englische Namen", async () => {
    const entry = (await redirects()).find((redirect) => redirect.source === "/features");
    expect(entry).toMatchObject({ destination: "/#features", permanent: true });
  });
});

// PromptPrinter costs nothing: price page, Pro page, refund and the app's billing don't exist. Their addresses were public or in mails and bookmarks; without a redirect they would be a 404.
describe("Umleitungen der Seiten ohne Bezahlung", () => {
  it.each([
    ["/pricing", "/open-source"],
    ["/pro-bald", "/open-source"],
    ["/rueckerstattung", "/terms"],
    ["/billing", "/usage"],
    ["/billing/:path*", "/usage"],
    ["/plans", "/usage"],
    ["/plans/:path*", "/usage"],
  ])("leitet %s dauerhaft auf %s", async (source, destination) => {
    const entry = (await redirects()).find((redirect) => redirect.source === source);
    expect(entry, source).toMatchObject({ destination, permanent: true });
  });

  it("zeigt auf Seiten, die es gibt", () => {
    for (const page of ["(marketing)/open-source", "(marketing)/(legal)/terms", "(app)/usage"]) {
      expect(existsSync(join(process.cwd(), "src", "app", page, "page.tsx")), page).toBe(true);
    }
  });

  it("lässt keine umgeleitete Seite als Ordner stehen (sie wäre nicht mehr erreichbar)", () => {
    for (const page of ["(marketing)/pricing", "(marketing)/pro-bald", "(marketing)/(legal)/rueckerstattung", "(app)/billing", "(app)/plans"]) {
      expect(existsSync(join(process.cwd(), "src", "app", page)), page).toBe(false);
    }
  });
});
