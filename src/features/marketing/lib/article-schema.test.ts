import { afterEach, describe, expect, it, vi } from "vitest";
import { LEGAL } from "@/shared/lib/legal";
import { articleJsonLd, formatLongDate } from "./article-schema";

describe("formatLongDate", () => {
  it("schreibt ein ISO-Datum britisch aus", () => {
    expect(formatLongDate("2026-10-01")).toBe("1 October 2026");
    expect(formatLongDate("2026-07-25")).toBe("25 July 2026");
  });

  // new Date("2026-10-01") is midnight UTC. In a time zone west of it that would be 30 September without `timeZone: "UTC"`.
  it("kippt am Monatsersten nicht auf den Vortag", () => {
    expect(formatLongDate("2026-01-01")).toBe("1 January 2026");
  });
});

describe("articleJsonLd", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function build() {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://staging.example.com");
    return articleJsonLd({
      type: "TechArticle",
      headline: "Getting started",
      description: "From your account to your first prompt.",
      path: "/docs/getting-started",
      published: "2026-07-25",
      updated: "2026-10-01",
    });
  }

  it("nennt Titel, Beschreibung und beide Daten", () => {
    expect(build()).toMatchObject({
      "@type": "TechArticle",
      headline: "Getting started",
      description: "From your account to your first prompt.",
      datePublished: "2026-07-25",
      dateModified: "2026-10-01",
      inLanguage: "en",
    });
  });

  it("baut jede Adresse aus der konfigurierten Origin", () => {
    const schema = build();
    expect(schema.mainEntityOfPage).toBe("https://staging.example.com/docs/getting-started");
    expect(schema.author).toMatchObject({ url: "https://staging.example.com/about" });
    expect(JSON.stringify(schema)).not.toContain("promptprinter.app");
  });

  // The same name as in the legal notice, no second hand-typed entry.
  it("nennt als Autor den Betreiber aus den Rechtsangaben", () => {
    expect(build().author).toMatchObject({ "@type": "Person", name: LEGAL.operator });
  });

  it("ist ohne Angabe ein gewöhnlicher Article", () => {
    const schema = articleJsonLd({
      headline: "x",
      description: "y",
      path: "/compare/x",
      published: "2026-10-01",
      updated: "2026-10-01",
    });
    expect(schema["@type"]).toBe("Article");
  });
});
