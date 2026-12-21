import { jsPDF } from "jspdf";
import { AI_GENERATED_FOOTER, AI_GENERATED_KEYWORD, AI_GENERATED_SUBJECT } from "@/shared/lib/ai-marker";

// Export eines gespeicherten Prompts als PDF, für jedes Konto. Der Markdown wird als echter, markierbarer Text
// gesetzt, nicht als gerastertes Bildschirmfoto (der Weg über jsPDFs `.html()` und html2canvas): die Datei bleibt
// klein, scharf in jeder Vergrösserung, durchsuchbar und kopierbar. Markdown nur flach (Überschriften,
// Aufzählungen, Hervorhebungszeichen entfernt): es sind Dokumente zum Lesen, kein vollständiger Markdown-Renderer,
// dafür reichen eine Gliederung und lesbarer Fliesstext.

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

export function markdownToPdf(title: string, markdown: string): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  // Als KI-Inhalt maschinenlesbar gekennzeichnet (EU-KI-Verordnung Art. 50 Abs. 2): Dokumenteigenschaften
  // der PDF, dazu unten auf jeder Seite sichtbar (shared/lib/ai-marker.ts).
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
    doc.setFont("helvetica", "bold");
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(text, contentWidth) as string[];
    ensureSpace(LINE_HEIGHT * lines.length);
    for (const line of lines) {
      doc.text(line, MARGIN, y);
      y += LINE_HEIGHT * (size / FONT.body) * 0.6 + LINE_HEIGHT * 0.5;
    }
    y += gapAfter;
  }

  function paragraph(text: string, indent = 0, font = "helvetica") {
    doc.setFont(font, "normal");
    doc.setFontSize(FONT.body);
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
      paragraph(line, 0, "courier");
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
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(150);
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.text(AI_GENERATED_FOOTER, MARGIN, pageHeight - 10);
    doc.text(`${i} / ${pageCount}`, pageWidth - MARGIN, pageHeight - 10, { align: "right" });
  }

  return doc;
}

export function downloadMarkdownAsPdf(filename: string, title: string, markdown: string): void {
  markdownToPdf(title, markdown).save(filename);
}
