import { describe, expect, it } from "vitest";
import { markdownToPdf } from "@/features/prompts/lib/pdf-export";

describe("markdownToPdf", () => {
  it("produces a non-empty PDF for a typical artifact", () => {
    const md = `# Streak Coach, Produktanforderungen

## Vision
Ein durchdachter Habit-Tracker.

## Im Scope
- Habit-CRUD mit täglichem Check-in
- **Wichtig**: KI-generierte Belohnungsvorschläge
- \`inline code\` sollte auch nicht crashen
`;
    const doc = markdownToPdf("Produktplan", md);
    const blob = doc.output("arraybuffer");
    expect(blob.byteLength).toBeGreaterThan(0);
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
  });

  it("kennzeichnet die PDF als KI-erzeugt: Dokumenteigenschaften und sichtbarer Hinweis auf jeder Seite", () => {
    const doc = markdownToPdf("Produktplan", "# Titel Text");
    const raw = doc.output();

    expect(raw).toContain("ai-generated");
    // Klammern stehen in PDF-Zeichenketten maskiert, deshalb nur der Anfang des Betreffs.
    expect(raw).toMatch(/\/Subject \(Made with AI/);
    expect(raw).toContain("made with AI");
  });

  it("sets fenced code literally without rendering the fence lines", () => {
    const md = [
      "```bash",
      "# build the image",
      "  docker build -t app .",
      "- **literal** `inline`",
      "```",
      "# Rendered heading",
    ].join("\r\n");
    const raw = markdownToPdf("Deployment", md).output();

    expect(raw).toContain("(# build the image) Tj");
    expect(raw).toContain("(  docker build -t app .) Tj");
    expect(raw).toContain("(- **literal** `inline`) Tj");
    expect(raw).not.toContain("(```bash) Tj");
    expect(raw).not.toContain("(```) Tj");
    expect(raw).toContain("(Rendered heading) Tj");
  });

  it("closes a fenced block only with the same marker and at least the opening length", () => {
    const md = [
      "````text",
      "```",
      "~~~~",
      "# still in the block",
      "`````",
      "~~~bash",
      "# also code",
      "~~~",
      "# Outside",
    ].join("\n");
    const raw = markdownToPdf("Mixed fences", md).output();

    expect(raw).toContain("(```) Tj");
    expect(raw).toContain("(~~~~) Tj");
    expect(raw).toContain("(# still in the block) Tj");
    expect(raw).toContain("(# also code) Tj");
    expect(raw).not.toContain("(````text) Tj");
    expect(raw).not.toContain("(`````) Tj");
    expect(raw).not.toContain("(~~~bash) Tj");
    expect(raw).not.toContain("(~~~) Tj");
    expect(raw).toContain("(Outside) Tj");
  });

  it("paginates long content across multiple pages", () => {
    const longMd = Array.from({ length: 400 }, (_, i) => `Zeile ${i} mit etwas Text zum Umbrechen.`).join(
      "\n"
    );
    const doc = markdownToPdf("Langes Dokument", longMd);
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
  });

  it("does not throw on empty content", () => {
    expect(() => markdownToPdf("Leer", "")).not.toThrow();
  });
});
