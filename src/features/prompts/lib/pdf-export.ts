import { jsPDF } from "jspdf";
import { AI_GENERATED_FOOTER, AI_GENERATED_KEYWORD, AI_GENERATED_SUBJECT } from "@/shared/lib/ai-marker";

// Export of a saved prompt as a PDF, for every account. The markdown is set as real, selectable text, not as a rasterised
// screenshot (the path through jsPDF's `.html()` and html2canvas): the file stays small, sharp at any magnification, searchable and
// copyable. Markdown only flat (headings, lists, emphasis characters removed): these are documents to read, no full markdown
// renderer, an outline and readable running text suffice for that.

// Helvetica and Courier, jsPDF's built-in fonts, cover only the Windows-1252 characters. A line with any other character, such
// as `→`, `Ł` or Cyrillic, is written as 2-byte pairs that Helvetica has no glyphs for, so it prints as garbage and
// can't be copied. Such a document is set in DejaVu Sans instead (public/fonts/dejavu-sans/, licence next to it).
// The font is fetched only for these documents: embedding it adds about 140 KB to each PDF, so a plain document
// stays on Helvetica and keeps its size.
export const UNICODE_FONT_URL = "/fonts/dejavu-sans/DejaVuSans.ttf";
const UNICODE_FONT = "DejaVuSans";
const WIN_ANSI_ABOVE_LATIN_1 = new Set("ŒœŠšŸŽžƒˆ˜–—‘’‚“”„†‡•…‰‹›€™");

/** True if a text has a character Helvetica can't set. */
export function needsUnicodeFont(...texts: string[]): boolean {
  return texts.some((text) =>
    Array.from(text).some((char) => char.codePointAt(0)! > 0xff && !WIN_ANSI_ABOVE_LATIN_1.has(char))
  );
}

/** Loads the TrueType file as the binary string jsPDF's `addFileToVFS` takes. */
export async function loadUnicodeFont(): Promise<string> {
  const response = await fetch(UNICODE_FONT_URL);
  if (!response.ok) throw new Error(`Font request failed: ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return binary;
}

// DejaVu Sans has no glyph for a tab or a control character, and jsPDF ends the whole line at a character
// without one. Helvetica draws them as nothing, so a tab becomes spaces and the rest goes.
function withoutControlCharacters(text: string): string {
  return text
    .replace(/\t/g, "    ").replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g, "");
}

// DejaVu Sans is registered in its regular weight only, so headings get a thin outline of their own colour
// instead of a second font file.
function fontSetter(doc: jsPDF, unicodeFont: string | undefined) {
  if (unicodeFont === undefined) {
    return { setFont: (style: "normal" | "bold") => doc.setFont("helvetica", style), boldText: {} };
  }
  doc.addFileToVFS("DejaVuSans.ttf", unicodeFont);
  doc.addFont("DejaVuSans.ttf", UNICODE_FONT, "normal");
  doc.setLineJoin("round");
  return {
    setFont: (style: "normal" | "bold") => {
      doc.setFont(UNICODE_FONT, "normal");
      if (style === "bold") doc.setLineWidth(doc.getFontSize() * 0.013);
    },
    boldText: { renderingMode: "fillThenStroke" as const },
  };
}

const MARGIN = 18; // mm
const LINE_HEIGHT = 5.2; // mm
const FONT = { body: 10, h1: 16, h2: 13, h3: 11 } as const;

function* exportLines(markdown: string) {
  let openFence: string | undefined;
  for (const raw of markdown.split("\n")) {
    const line = raw.replace(/\r$/, "");
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (openFence) {
      if (
        fence &&
        fence[1][0] === openFence[0] &&
        fence[1].length >= openFence.length &&
        /^[ \t]*$/.test(fence[2])
      ) {
        openFence = undefined;
      } else {
        yield { line, code: true };
      }
      continue;
    }
    if (fence && (fence[1][0] === "~" || !fence[2].includes("`"))) {
      openFence = fence[1];
      continue;
    }
    yield { line, code: false };
  }
}

// What the PDF shows: the title, the footer and every line but the fences, whose info string (```中文) is never
// printed. The font choice and the missing-glyph notice look only at these.
function visibleTexts(title: string, markdown: string): string[] {
  return [title, AI_GENERATED_FOOTER, ...Array.from(exportLines(withLineFeeds(markdown)), ({ line }) => line)];
}

// A carriage return ends a line, alone (old Mac files) or before a line feed (Windows).
function withLineFeeds(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/**
 * `unicodeFont` is the file from `loadUnicodeFont`. It is used only if the text needs it; without it, every text
 * is set in Helvetica, and code in Courier.
 */
export function markdownToPdf(title: string, markdown: string, unicodeFont?: string): jsPDF {
  const lines = withLineFeeds(markdown);
  if (unicodeFont !== undefined && needsUnicodeFont(...visibleTexts(title, lines))) {
    return renderPdf(withoutControlCharacters(withLineFeeds(title)), withoutControlCharacters(lines), unicodeFont);
  }
  return renderPdf(title, lines, undefined);
}

function renderPdf(title: string, markdown: string, unicodeFont: string | undefined): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const { setFont, boldText } = fontSetter(doc, unicodeFont);
  // Marked machine-readably as AI content (EU AI Act Art. 50(2)): the PDF's document properties, plus visibly at the bottom of every
  // page (shared/lib/ai-marker.ts).
  doc.setProperties({
    title,
    subject: AI_GENERATED_SUBJECT,
    keywords: AI_GENERATED_KEYWORD,
    creator: "PromptPrinter",
  });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - MARGIN * 2;
  let y = MARGIN;

  function ensureSpace(needed: number) {
    if (y + needed > pageHeight - MARGIN) {
      doc.addPage();
      y = MARGIN;
    }
  }

  function heading(text: string, size: number, gapAfter: number) {
    doc.setFontSize(size);
    setFont("bold");
    const lines = doc.splitTextToSize(text, contentWidth) as string[];
    ensureSpace(LINE_HEIGHT * lines.length);
    for (const line of lines) {
      doc.text(line, MARGIN, y, boldText);
      y += LINE_HEIGHT * (size / FONT.body) * 0.6 + LINE_HEIGHT * 0.5;
    }
    y += gapAfter;
  }

  function paragraph(text: string, indent = 0, code = false) {
    doc.setFontSize(FONT.body);
    // Code keeps Courier's fixed width; only a line Courier can't set takes the Unicode font. That line keeps its
    // spaces, so they copy, and moves right by what DejaVu's narrower spaces lose, so it lines up with the lines
    // around it. An indent wider than half the page gets no such shift and wraps like any other line.
    const unicodeCode = code && unicodeFont !== undefined && needsUnicodeFont(text);
    if (code) doc.setFont("courier", "normal");
    const leading = unicodeCode ? " ".repeat(/^ */.exec(text)![0].length) : "";
    const courierIndent = doc.getTextWidth(leading);
    if (!code || unicodeCode) setFont("normal");
    if (courierIndent <= contentWidth / 2) indent += courierIndent - doc.getTextWidth(leading);
    const lines = doc.splitTextToSize(text, contentWidth - indent) as string[];
    for (const line of lines) {
      ensureSpace(LINE_HEIGHT);
      doc.text(line, MARGIN + indent, y);
      y += LINE_HEIGHT;
    }
  }

  heading(title, FONT.h1, 4);

  for (const { line, code } of exportLines(markdown)) {
    if (code) {
      paragraph(line, 0, true);
      continue;
    }
    if (line.trim() === "") {
      y += LINE_HEIGHT * 0.5;
      continue;
    }

    const h3 = /^### +(.*)/.exec(line);
    const h2 = /^## +(.*)/.exec(line);
    const h1 = /^# +(.*)/.exec(line);
    if (h1) {
      ensureSpace(LINE_HEIGHT * 2.5);
      heading(h1[1], FONT.h1, 2);
      continue;
    }
    if (h2) {
      ensureSpace(LINE_HEIGHT * 2);
      heading(h2[1], FONT.h2, 1.5);
      continue;
    }
    if (h3) {
      ensureSpace(LINE_HEIGHT * 1.5);
      heading(h3[1], FONT.h3, 1);
      continue;
    }

    // Strip markdown emphasis/code markers rather than rendering them, real
    // inline bold/mono runs would need per-span styling jsPDF's plain text()
    // doesn't give for free, and isn't worth it for a reference export.
    const clean = line
      .replace(/^[-*]\s+/, "•  ")
      .replace(/\*\*(.*?)\*\*/g, "$1")
      .replace(/`([^`]*)`/g, "$1");
    const isListItem = /^[-*]\s+/.test(line);
    paragraph(clean, isListItem ? 4 : 0);
  }

  // Footer on every page, added last so the page count is final.
  const pageCount = doc.getNumberOfPages();
  setFont("normal");
  doc.setFontSize(8);
  doc.setTextColor(150);
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.text(AI_GENERATED_FOOTER, MARGIN, pageHeight - 10);
    doc.text(`${i} / ${pageCount}`, pageWidth - MARGIN, pageHeight - 10, { align: "right" });
  }

  return doc;
}

function hasMissingGlyphs(doc: jsPDF, texts: string[]): boolean {
  doc.setFont(UNICODE_FONT, "normal");
  type TrueTypeFont = { metadata?: { cmap?: { unicode?: { codeMap?: Record<number, number> } } } };
  const glyphs = (doc.getFont() as TrueTypeFont).metadata?.cmap?.unicode?.codeMap ?? {};
  return texts.some((text) =>
    Array.from(text).some((char) => needsUnicodeFont(char) && !glyphs[char.codePointAt(0)!])
  );
}

/** Why a downloaded PDF may not show every character, for a notice next to the download. */
export type PdfExportNotice = "fontUnavailable" | "missingCharacters";

export async function downloadMarkdownAsPdf(
  filename: string,
  title: string,
  markdown: string
): Promise<PdfExportNotice | undefined> {
  const texts = visibleTexts(title, markdown);
  if (!needsUnicodeFont(...texts)) {
    markdownToPdf(title, markdown).save(filename);
    return undefined;
  }
  // Without the font (offline, a failed request) the PDF is still saved, in Helvetica as before, and the notice
  // says so. DejaVu Sans has no Chinese, Japanese, Korean or emoji glyphs: those characters stay out of the PDF.
  // A response that isn't a font (a login page, a proxy's error page) fails in jsPDF and gets the same fallback.
  const unicodeFont = await loadUnicodeFont().catch(() => undefined);
  let doc: jsPDF | undefined;
  try {
    doc = unicodeFont === undefined ? undefined : markdownToPdf(title, markdown, unicodeFont);
  } catch {
    doc = undefined;
  }
  if (doc === undefined) {
    markdownToPdf(title, markdown).save(filename);
    return "fontUnavailable";
  }
  doc.save(filename);
  // The notice checks what DejaVu drew: without the control characters, which can move a fence.
  const drawn = visibleTexts(withoutControlCharacters(title), withoutControlCharacters(withLineFeeds(markdown)));
  return hasMissingGlyphs(doc, drawn) ? "missingCharacters" : undefined;
}
