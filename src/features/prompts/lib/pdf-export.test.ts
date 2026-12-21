import { readFileSync } from "node:fs";
import { join } from "node:path";
import { jsPDF } from "jspdf";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  downloadMarkdownAsPdf,
  markdownToPdf,
  needsUnicodeFont,
  UNICODE_FONT_URL,
} from "@/features/prompts/lib/pdf-export";
import { PUBLIC_PREFIXES } from "@/shared/lib/app-routes";

const FONT_FILE = readFileSync(join(process.cwd(), "public", UNICODE_FONT_URL));
const FONT = FONT_FILE.toString("latin1");

// The text a PDF viewer would copy: each `<hex> Tj` holds glyph ids, and the font's ToUnicode map turns them back
// into characters. jsPDF writes uncompressed streams, so no PDF parser is needed.
function extractText(raw: string): string {
  const glyphToChar = new Map<string, string>();
  for (const [, glyph, code] of raw.matchAll(/<([0-9a-f]{4})><([0-9a-f]+)>/gi)) {
    glyphToChar.set(glyph.toLowerCase(), String.fromCodePoint(parseInt(code, 16)));
  }
  return [...raw.matchAll(/<([0-9a-f]+)> Tj/gi)]
    .map(([, hex]) => hex.match(/.{4}/g)!.map((glyph) => glyphToChar.get(glyph.toLowerCase()) ?? "?").join(""))
    .join("\n");
}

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
    // Parentheses stand escaped in PDF strings, so only the start of the subject.
    expect(raw).toMatch(/\/Subject \(Made with AI/);
    expect(raw).toContain("made with AI");
  });

  it("ends a line at a lone carriage return, fences included", () => {
    const raw = markdownToPdf("Old Mac file", "# First\rSecond\r```sh\recho hi\r```\rafter").output();

    expect(raw).toContain("(First) Tj");
    expect(raw).toContain("(Second) Tj");
    expect(raw).toContain("(echo hi) Tj");
    expect(raw).toContain("(after) Tj");
    expect(raw).not.toContain("(```) Tj");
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

describe("PDF export with characters outside Windows-1252", () => {
  const sample = "Hello Привет → Łódź café";

  // jsPDF copies `jsPDF.API` onto every new document, after its own methods: a `save` there replaces the download.
  const api = jsPDF.API as unknown as Record<string, unknown>;
  function stubSave() {
    const save = vi.fn(function (this: jsPDF) {
      return this;
    });
    api.save = save;
    return save;
  }

  afterEach(() => {
    delete api.save;
    vi.unstubAllGlobals();
  });

  it("knows which texts Helvetica can set", () => {
    expect(needsUnicodeFont("Hello café", "Grüsse — “so” … 5 €")).toBe(false);
    for (const text of ["→", "Łódź", "Привет", "≥ 3", "✓", "Ελληνικά"]) expect(needsUnicodeFont(text)).toBe(true);
  });

  it("sets arrows, Polish and Cyrillic as text that can be copied", () => {
    const raw = markdownToPdf("Gespeicherter Prompt", `# Kopf → Ü\n\n${sample}`, FONT).output();

    expect(raw).toContain("/BaseFont /DejaVuSans");
    expect(raw).not.toMatch(/\(\x00H\x00e/);
    const text = extractText(raw);
    expect(text).toContain(sample);
    expect(text).toContain("Kopf → Ü");
    expect(text).toContain("made with AI");
    // Headings keep their weight as an outline of the same colour.
    expect(raw).toMatch(/2 Tr\n[^\n]*Td\n<[0-9a-f]+> Tj/);
  });

  it("keeps the rest of a line after a tab or a control character", () => {
    const raw = markdownToPdf("Saved prompt", "→ x\nA\tB tab\nx\u0085y\u0001z\r\nend", FONT).output();

    const text = extractText(raw);
    expect(text).toContain("A    B tab");
    expect(text).toContain("xyz");
    expect(text).toContain("end");
  });

  it("ends a line at a carriage return, a CRLF and a line feed", () => {
    const raw = markdownToPdf("Saved prompt", "Łódź → first\rsecond\r\nthird\nfourth", FONT).output();

    const lines = extractText(raw).split("\n");
    for (const line of ["Łódź → first", "second", "third", "fourth"]) expect(lines).toContain(line);
  });

  it("keeps fenced code in Courier and sets only lines Courier can't in DejaVu Sans", () => {
    const md = ["Pfeil →", "```bash", "  docker build -t app .", "echo \"a → b\"", "\tindented", "```", "after"].join("\n");
    const raw = markdownToPdf("Saved prompt", md, FONT).output();

    expect(raw).toContain("(  docker build -t app .) Tj");
    expect(raw).toContain("(    indented) Tj");
    const text = extractText(raw);
    expect(text).toContain('echo "a → b"');
    expect(text).toContain("after");
    expect(text).not.toContain("```");
  });

  it("starts an indented code line in the Unicode font in the same column as in Courier", () => {
    const raw = markdownToPdf("T", "→ doc\n```\n    four\n    four →\n```", FONT).output();

    // Each line is "x y Td" then its text, spaces included. The DejaVu line moves right by what its four spaces
    // are narrower than Courier's (6 pt each at 10 pt), so its first letter lands where Courier's does.
    const dejavu = new jsPDF({ unit: "pt" });
    dejavu.addFileToVFS("DejaVuSans.ttf", FONT);
    dejavu.addFont("DejaVuSans.ttf", "DejaVuSans", "normal");
    dejavu.setFont("DejaVuSans", "normal");
    dejavu.setFontSize(10);
    const dejavuSpaces = dejavu.getTextWidth("    ");
    const lines = [...raw.matchAll(/([\d.]+) [\d.]+ Td\n(\(.*?\)|<[0-9a-f]+>) Tj/gi)];
    const i = lines.findIndex(([, , text]) => text === "(    four)");
    const marginX = Number(lines[i][1]);
    const dejavuX = Number(lines[i + 1][1]);
    expect(lines[i + 1][2]).toMatch(/^</);
    expect(dejavuX + dejavuSpaces - marginX).toBeCloseTo(4 * 6, 1);
  });

  it("keeps a Unicode code line's leading spaces as text, however deep the indent", () => {
    const deep = `${" ".repeat(96)}print('→')`;
    const raw = markdownToPdf("T", ["```python", "    echo hello", "    echo →", deep, "```"].join("\n"), FONT).output();

    const text = extractText(raw);
    expect(text).toContain("    echo →");
    expect(text.replace(/\s+/g, " ")).toContain("print('→')");
    // Every line starts on the page.
    for (const [, x] of raw.matchAll(/([\d.]+) [\d.]+ Td/g)) expect(Number(x)).toBeLessThan(595.28 - 51);
  });

  it("keeps Helvetica and the file size for text it can set", () => {
    const withFont = markdownToPdf("Saved prompt", "Hello London café — “so”", FONT).output("arraybuffer");
    const without = markdownToPdf("Saved prompt", "Hello London café — “so”").output("arraybuffer");

    expect(withFont.byteLength).toBe(without.byteLength);
    expect(new TextDecoder().decode(withFont)).not.toContain("DejaVuSans");
  });

  it("loads the font only for a document that needs it and saves without a notice", async () => {
    const fetchFont = vi.fn(async () => new Response(FONT_FILE));
    vi.stubGlobal("fetch", fetchFont);
    const save = stubSave();

    await expect(downloadMarkdownAsPdf("a.pdf", "Saved prompt", "Hello London")).resolves.toBeUndefined();
    expect(fetchFont).not.toHaveBeenCalled();
    await expect(downloadMarkdownAsPdf("b.pdf", "Saved prompt", sample)).resolves.toBeUndefined();
    expect(fetchFont).toHaveBeenCalledWith(UNICODE_FONT_URL);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("still saves the PDF and says so when the font can't be loaded", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 503 })));
    const save = stubSave();

    await expect(downloadMarkdownAsPdf("a.pdf", "Saved prompt", sample)).resolves.toBe("fontUnavailable");
    expect(save).toHaveBeenCalledWith("a.pdf");
  });

  it("still saves the PDF when the answer isn't a font", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<!DOCTYPE html><title>Login</title>")));
    const save = stubSave();

    await expect(downloadMarkdownAsPdf("a.pdf", "Saved prompt", sample)).resolves.toBe("fontUnavailable");
    expect(save).toHaveBeenCalledWith("a.pdf");
  });

  // The proxy runs for .ttf too (its matcher only skips images): outside a public prefix, a visitor without a
  // session would get /login instead of the font.
  it("serves the font from a public path, next to its licence", () => {
    expect(PUBLIC_PREFIXES.some((prefix) => UNICODE_FONT_URL.startsWith(`${prefix}/`))).toBe(true);
    const licence = readFileSync(join(process.cwd(), "public", UNICODE_FONT_URL, "..", "LICENSE"), "utf8");
    expect(licence).toContain("Bitstream Vera");
    expect(licence).toContain("DejaVu");
  });

  it("ignores a fence's label, which the PDF never shows", async () => {
    const fetchFont = vi.fn(async () => new Response(FONT_FILE));
    vi.stubGlobal("fetch", fetchFont);
    stubSave();

    await expect(downloadMarkdownAsPdf("a.pdf", "Saved prompt", "```中文\necho hi\n```")).resolves.toBeUndefined();
    expect(fetchFont).not.toHaveBeenCalled();
    await expect(downloadMarkdownAsPdf("b.pdf", "Saved prompt", "```中文\necho a → b\n```")).resolves.toBeUndefined();
    expect(fetchFont).toHaveBeenCalledTimes(1);
    await expect(downloadMarkdownAsPdf("c.pdf", "Saved prompt", "```text\necho 中文 → b\n```")).resolves.toBe(
      "missingCharacters"
    );
    // A control character after a fence moves the pairing once it's gone: "```中文" ends up drawn as code.
    await expect(
      downloadMarkdownAsPdf("d.pdf", "Saved prompt", "→\n```\n```\u0001\n```\n```中文\nx\n```")
    ).resolves.toBe("missingCharacters");
  });

  it("says when the font has no glyph for a character, and only then", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(FONT_FILE)));
    stubSave();

    await expect(downloadMarkdownAsPdf("a.pdf", "Saved prompt", "Hello 中文 world")).resolves.toBe(
      "missingCharacters"
    );
    await expect(downloadMarkdownAsPdf("b.pdf", "Saved prompt", "Go 🚀")).resolves.toBe("missingCharacters");
    await expect(downloadMarkdownAsPdf("c.pdf", "Saved prompt", "Done ✓\uFE0F → next")).resolves.toBeUndefined();
  });
});
