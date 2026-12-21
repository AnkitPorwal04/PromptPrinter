import { afterEach, describe, expect, it, vi } from "vitest";
import { COMPARISONS, COMPARISONS_UPDATED, comparisonHref } from "@/features/marketing/lib/comparisons";
import { TASK_GUIDES, TASK_GUIDES_UPDATED, taskGuideHref } from "@/features/marketing/lib/task-guides";
import { DOCS_ORDER, docHref } from "@/shared/lib/docs-nav";
import { isoFromEnglishDate } from "@/shared/lib/english-date";
import { LEGAL } from "@/shared/lib/legal";
import sitemap from "./sitemap";

// Security-Audit finding L-6: BASE used to be the literal string
// "https://promptprinter.app" — a domain that isn't actually assigned to this
// deployment yet (see robots.test.ts for the same fix on that file). Every
// entry now derives from siteUrl(), so the sitemap always matches wherever
// the app is actually configured to run.
describe("sitemap", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("builds every entry from the configured app origin", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://staging.example.com");
    const entries = sitemap();

    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry.url.startsWith("https://staging.example.com/")).toBe(true);
    }
  });

  it("never hardcodes a domain the deployment doesn't own", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://staging.example.com");
    const entries = sitemap();
    expect(entries.some((e) => e.url.includes("promptprinter.app"))).toBe(false);
  });

  it("includes the marketing, docs and legal pages", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://staging.example.com");
    const paths = sitemap().map((e) => e.url.replace("https://staging.example.com", ""));

    expect(paths).toEqual(
      expect.arrayContaining(["/", "/open-source", "/skill", "/terminal", "/mcp", "/docs", "/privacy", "/legal-notice"])
    );
  });

  // /features redirects to /#features (next.config.ts) since its content
  // moved back onto the landing page. arrayContaining above can't catch a
  // stale entry, so this asserts the absence directly.
  it("does not list the retired /features redirect", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://staging.example.com");
    expect(sitemap().some((e) => e.url.endsWith("/features"))).toBe(false);
  });

  // Pricing page, Pro page and refund redirect (next.config.ts): a redirect in the sitemap is a crawl error.
  it("führt keine der umgeleiteten Seiten ohne Bezahlung", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://staging.example.com");
    const paths = sitemap().map((e) => new URL(e.url).pathname);
    for (const path of ["/pricing", "/pro-bald", "/rueckerstattung"]) expect(paths, path).not.toContain(path);
  });

  // #251: lastmod counts only if it is true. The build time is no change.
  describe("lastModified", () => {
    const byPath = () =>
      new Map(sitemap().map((e) => [new URL(e.url).pathname, e.lastModified]));

    it("nimmt für Hilfe-Artikel das Datum aus docs-nav", () => {
      const entries = byPath();
      for (const article of DOCS_ORDER) {
        expect(entries.get(docHref(article.slug)), article.slug).toBe(article.updated);
      }
    });

    it("nimmt für Vergleiche und die Übersicht COMPARISONS_UPDATED", () => {
      const entries = byPath();
      expect(entries.get("/compare")).toBe(COMPARISONS_UPDATED);
      for (const comparison of COMPARISONS) {
        expect(entries.get(comparisonHref(comparison.slug)), comparison.slug).toBe(COMPARISONS_UPDATED);
      }
    });

    it("nimmt für Aufgabenseiten und die Übersicht TASK_GUIDES_UPDATED", () => {
      const entries = byPath();
      expect(entries.get("/tasks")).toBe(TASK_GUIDES_UPDATED);
      for (const guide of TASK_GUIDES) {
        expect(entries.get(taskGuideHref(guide.slug)), guide.slug).toBe(TASK_GUIDES_UPDATED);
      }
    });

    it("nimmt für Rechtstexte das Datum aus legal.ts als ISO-Datum", () => {
      const entries = byPath();
      const legalUpdated = isoFromEnglishDate(LEGAL.lastUpdated);
      expect(legalUpdated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const path of ["/privacy", "/cookies", "/terms", "/acceptable-use", "/legal-notice"]) {
        expect(entries.get(path), path).toBe(legalUpdated);
      }
    });

    it("lässt lastModified weg, wo es kein gepflegtes Datum gibt", () => {
      const entries = byPath();
      for (const path of ["/", "/open-source", "/skill", "/about", "/contact"]) {
        expect(entries.get(path), path).toBeUndefined();
      }
    });

    it("nutzt nirgends die Buildzeit: zwei Läufe zu verschiedenen Zeiten sind gleich", () => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date("2026-11-01T10:00:00Z"));
        const first = JSON.stringify(sitemap());
        vi.setSystemTime(new Date("2027-05-05T10:00:00Z"));
        expect(JSON.stringify(sitemap())).toBe(first);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
