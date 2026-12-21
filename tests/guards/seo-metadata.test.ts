import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { Metadata } from "next";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import sitemap from "@/app/sitemap";
import { socialCardFor } from "@/features/marketing/lib/social-card";

// Pins what every public page must bring for search engines.
// ─── Why a guard ───────────────────────────────────────────────────────────
// Next doesn't merge `alternates`, `openGraph` and `twitter` per field: what a page doesn't set itself it inherits as a whole from
// the root layout. A page without its own canonical thus silently claims to be the start page. That happened twice without
// anything looking broken: first on every subpage, then /login, /signup and the password pages remained (found with curl against
// the live site). With `openGraph` it was the same: every shared subpage carried the title and `og:url` of the start page.
// The error is invisible in the browser, so the rule stands here. The marketing pages are really imported and their `metadata`
// export read, not just the source text searched: a title from docs-nav.ts or a description with an inserted price stands in no regex.

const APP_DIR = join(process.cwd(), "src", "app");
const MARKETING_DIR = join(APP_DIR, "(marketing)");
const ORIGIN = "https://seo-guard.example";

function pagesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return pagesIn(full);
    return entry.name === "page.tsx" ? [full] : [];
  });
}

/** `src/app/(marketing)/(legal)/terms/page.tsx` becomes `/terms`. */
function routeOf(file: string): string {
  const segments = relative(APP_DIR, file)
    .replace(/\\/g, "/")
    .split("/")
    .slice(0, -1)
    .filter((segment) => !segment.startsWith("("));
  return `/${segments.join("/")}`;
}

type PublicPage = { route: string; metadata: Metadata | undefined };

type Params = Record<string, string>;

type PageModule = {
  metadata?: Metadata;
  generateStaticParams?: () => Params[] | Promise<Params[]>;
  generateMetadata?: (props: { params: Promise<Params> }) => Promise<Metadata>;
};

const pages: PublicPage[] = [];
// Dynamic pages with noindex (a prompt shared by link) deliberately stand outside the search and need neither canonical nor
// preview. They are recorded here by name so a real page doesn't silently drop out.
const noindexRoutes: string[] = [];

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_APP_URL", ORIGIN);
  for (const file of pagesIn(MARKETING_DIR)) {
    const mod = (await import(/* @vite-ignore */ file)) as PageModule;
    const route = routeOf(file);

    const robots = mod.metadata?.robots;
    if (route.includes("[") && robots && typeof robots === "object" && robots.index === false) {
      noindexRoutes.push(route);
      continue;
    }

    // A dynamic route (/compare/[slug]) stands for as many pages as generateStaticParams names. Each of them is checked individually.
    if (mod.generateStaticParams && mod.generateMetadata) {
      for (const params of await mod.generateStaticParams()) {
        pages.push({
          route: route.replace(/\[(\w+)\]/g, (_, key: string) => params[key]),
          metadata: await mod.generateMetadata({ params: Promise.resolve(params) }),
        });
      }
      continue;
    }

    pages.push({ route, metadata: mod.metadata });
  }
}, 120_000);

afterAll(() => {
  vi.unstubAllEnvs();
});

/** All pages except the start page: for them the inherited "/" is right. */
function subpages(): PublicPage[] {
  return pages.filter((page) => page.route !== "/");
}

/** The title as text, whether set as a string or as `{ absolute }`. */
function titleOf(metadata: Metadata | undefined): string {
  const title = metadata?.title;
  if (typeof title === "string") return title;
  if (title && "absolute" in title) return title.absolute;
  return "";
}

function duplicates(values: string[]): string[] {
  return values.filter((value, index) => values.indexOf(value) !== index);
}

describe("SEO-Metadaten der öffentlichen Seiten", () => {
  it("nimmt nur die geteilten Prompts aus der Suche", () => {
    expect(noindexRoutes).toEqual(["/shared/[token]"]);
  });

  it("findet die öffentlichen Seiten überhaupt", () => {
    const routes = pages.map((page) => page.route);
    expect(pages.length).toBeGreaterThan(15);
    expect(routes).toContain("/");
    expect(routes.filter((route) => route.includes("["))).toEqual([]);
  });

  it("gibt jeder Unterseite ihr eigenes Canonical", () => {
    const wrong = subpages()
      .filter((page) => page.metadata?.alternates?.canonical !== page.route)
      .map((page) => `${page.route} -> ${String(page.metadata?.alternates?.canonical)}`);

    expect(wrong, `Canonical stimmt nicht mit dem Pfad überein:\n${wrong.join("\n")}`).toEqual([]);
  });

  it("gibt jeder Unterseite ihre eigene Vorschau beim Teilen", () => {
    const wrong = subpages()
      .filter((page) => {
        const og = page.metadata?.openGraph;
        return !og || og.url !== page.route || !og.title || !og.description || !og.images;
      })
      .map((page) => page.route);

    expect(
      wrong,
      `Diese Seiten erben openGraph vom Root-Layout und sehen geteilt aus wie ` +
        `die Startseite. Nimm pageMetadata():\n${wrong.join("\n")}`
    ).toEqual([]);
  });

  // #250: a single word as a title fits only searches for the page name. /skill is the only page for people searching for the Claude Code skill and must say so in title and description.
  it("nennt auf /skill Claude Code in Titel und Beschreibung", () => {
    const skill = pages.find((page) => page.route === "/skill");
    expect(titleOf(skill?.metadata)).toContain("Claude Code");
    expect(skill?.metadata?.description).toContain("Claude Code");
  });

  // #253: help articles, comparisons, task pages and chapters of the prompting guide are shared as an answer to a question. The
  // preview must show their topic and mark them as an article, with the same data as the author line.
  describe("Hilfe-Artikel, Vergleiche, Aufgabenseiten und Anleitung", () => {
    const articles = () =>
      pages.filter((page) => /^\/(docs|compare|tasks|prompt-engineering)\/[^/]+$/.test(page.route));
    // The guide's cards are named shorter than their path.
    const cardKind = (segment: string) => (segment === "prompt-engineering" ? "guide" : segment);

    it("findet alle Sorten", () => {
      const routes = articles().map((page) => page.route);
      expect(routes.some((route) => route.startsWith("/docs/"))).toBe(true);
      expect(routes.some((route) => route.startsWith("/compare/"))).toBe(true);
      expect(routes.some((route) => route.startsWith("/tasks/"))).toBe(true);
      expect(routes.some((route) => route.startsWith("/prompt-engineering/"))).toBe(true);
    });

    it("senden og:type article mit Veröffentlichungs- und Änderungsdatum", () => {
      const wrong = articles()
        .filter((page) => {
          const og = page.metadata?.openGraph as Record<string, unknown> | null | undefined;
          return og?.type !== "article" || !og.publishedTime || !og.modifiedTime;
        })
        .map((page) => page.route);

      expect(wrong).toEqual([]);
    });

    it("zeigen ein eigenes Bild, nicht die Karte der Startseite, und jede Seite ein anderes", () => {
      const urls = articles().map((page) => {
        const image = page.metadata?.openGraph?.images;
        const first = Array.isArray(image) ? image[0] : image;
        return typeof first === "string" ? first : first instanceof URL ? first.pathname : (first?.url ?? "");
      });

      for (const url of urls) expect(String(url)).toMatch(/^\/og\/(docs|compare|tasks|guide)\/[\w-]+\.png$/);
      expect(duplicates(urls.map(String))).toEqual([]);
    });

    it("zeigen auf eine Karte, die es gibt", () => {
      for (const page of articles()) {
        const [, segment, slug] = page.route.split("/");
        expect(socialCardFor(cardKind(segment), slug), page.route).not.toBeNull();
      }
    });
  });

  it("vergibt jeden Titel nur einmal", () => {
    const titles = subpages().map((page) => titleOf(page.metadata));
    expect(titles).not.toContain("");
    expect(duplicates(titles)).toEqual([]);
  });

  // From about 60 characters Google cuts the title off in the result list. Short titles get " · PromptPrinter" appended, which counts too.
  it("hält jeden Titel so kurz, dass er in der Suche ganz zu lesen ist", () => {
    const tooLong = subpages()
      .map((page) => {
        const title = page.metadata?.title;
        const shown = typeof title === "string" ? `${title} · PromptPrinter` : titleOf(page.metadata);
        return { route: page.route, shown };
      })
      .filter(({ shown }) => shown.length > 65)
      .map(({ route, shown }) => `${route}: ${shown.length} Zeichen`);

    expect(tooLong).toEqual([]);
  });

  it("vergibt jede Beschreibung nur einmal und lässt keine leer", () => {
    const descriptions = subpages().map((page) => page.metadata?.description ?? "");
    const tooShort = subpages()
      .filter((page) => (page.metadata?.description ?? "").length < 40)
      .map((page) => page.route);

    expect(tooShort, `Beschreibung fehlt oder ist zu kurz:\n${tooShort.join("\n")}`).toEqual([]);
    expect(duplicates(descriptions)).toEqual([]);
  });

  // A new page without a sitemap entry is found by Google only through links, an entry without a page is a crawl error. Nobody
  // notices either otherwise. Excepted are pages that set themselves to `noindex`: a sitemap entry for a page that shouldn't be in the index would contradict itself.
  it("führt genau die öffentlichen Seiten in der Sitemap", () => {
    const listed = sitemap()
      .map((entry) => entry.url.replace(ORIGIN, "") || "/")
      .sort();
    const routes = pages
      .filter((page) => (page.metadata?.robots as { index?: boolean } | undefined)?.index !== false)
      .map((page) => page.route)
      .sort();

    expect(listed).toEqual(routes);
  });
});

describe("Formularseiten", () => {
  const authPages = pagesIn(join(APP_DIR, "(auth)"));

  it("setzen ihr eigenes Canonical", () => {
    const missing = authPages
      .filter((file) => !/canonical\s*:/.test(readFileSync(file, "utf8")))
      .map((file) => relative(process.cwd(), file).replace(/\\/g, "/"));

    expect(authPages.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });

  it("bleiben aus dem Suchindex", () => {
    const authLayout = readFileSync(join(APP_DIR, "(auth)", "layout.tsx"), "utf8");
    expect(authLayout).toMatch(/robots\s*:\s*\{\s*index\s*:\s*false\s*,\s*follow\s*:\s*true\s*\}/);
  });
});
