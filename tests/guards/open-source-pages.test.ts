import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildLlmsTxt } from "@/app/llms.txt/build-llms-txt";
import { REPO_URL, SELF_HOSTING_DOC_PATH } from "@/features/marketing/lib/open-source";
import { docBySlug, docHref } from "@/shared/lib/docs-nav";

// PromptPrinter is open source and also runs without an account (terminal with --local) or self-hosted. This guard pins the
// public places where that is visible: the landing page (card under the three steps and the closing), the about page, /terminal,
// the help article and llms.txt. All point to the same repo (features/marketing/lib/open-source.ts), none mentions Pro or a price.

const ROOT = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const HOW_IT_WORKS = "src/features/marketing/components/how-it-works.tsx";
const FINAL_CTA = "src/features/marketing/components/final-cta.tsx";
const ABOUT = "src/app/(marketing)/about/page.tsx";
const TERMINAL = "src/app/(marketing)/terminal/page.tsx";
const ARTICLE = "src/app/(marketing)/docs/self-hosting/page.tsx";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Open Source auf den öffentlichen Seiten", () => {
  it("das Repo ist das der Web-App", () => {
    expect(REPO_URL).toBe("https://github.com/BajKasum/PromptPrinter");
  });

  it("die Landing sagt es in Finns Worten und verlinkt Repo und Anleitung", () => {
    const howItWorks = read(HOW_IT_WORKS);
    expect(howItWorks).toMatch(/I&apos;m open\s+source/);
    expect(howItWorks).toContain("href={REPO_URL}");
    expect(howItWorks).toContain("href={SELF_HOSTING_DOC_PATH}");

    const finalCta = read(FINAL_CTA);
    expect(finalCta).toMatch(/all of my code is open on/);
    expect(finalCta).toContain("href={REPO_URL}");
  });

  it("die Über-Seite nennt MIT, das Repo und den Artikel", () => {
    const about = read(ABOUT);
    expect(about).toContain("PromptPrinter is open source");
    expect(about).toContain("MIT License");
    expect(about).toContain("href={REPO_URL}");
    expect(about).toContain("href={SELF_HOSTING_DOC_PATH}");
  });

  it("/terminal zeigt den Weg ohne Konto", () => {
    const terminal = read(TERMINAL);
    expect(terminal).toContain("cliLocalSteps()");
    expect(terminal).toContain("Without an account, with a free model");
  });

  it("der Hilfe-Artikel existiert, steht in der Navigation und ist das Ziel der Links", () => {
    const doc = docBySlug("self-hosting");
    expect(doc).toBeDefined();
    expect(docHref("self-hosting")).toBe(SELF_HOSTING_DOC_PATH);
    expect(existsSync(join(ROOT, ARTICLE))).toBe(true);
  });

  it("llms.txt nennt Open Source, das Repo und den Artikel", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://staging.example.com");
    const text = buildLlmsTxt();
    expect(text).toContain("## Open source");
    expect(text).toContain(REPO_URL);
    expect(text).toContain(`[Self-hosting](https://staging.example.com${SELF_HOSTING_DOC_PATH})`);
    expect(text).toContain("--local");
  });

  it("keine dieser Stellen nennt Pro, einen Preis oder ein Bau-Tool", () => {
    // No Pro and no price: there is nothing to buy. No build tools: rule for new texts in CLAUDE.md.
    for (const path of [HOW_IT_WORKS, FINAL_CTA, ABOUT, TERMINAL, ARTICLE]) {
      const source = read(path);
      expect(source, path).not.toMatch(/\bPro\b|€|\bEUR\b|Kreditkarte|[Cc]redit card/);
      expect(source, path).not.toMatch(/\b(Lovable|Cursor|v0|Bolt|Replit)\b/);
    }
  });
});
