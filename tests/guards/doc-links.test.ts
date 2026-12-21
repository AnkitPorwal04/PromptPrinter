import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// No reference in the doc files runs into nothing.
// CLAUDE.md was cut from 1739 to about 420 lines, the history moved to docs/CHANGELOG-2026.md. Other files refer to sections
// ("the reasoning stands in CLAUDE.md"): a moved section breaks these references SILENTLY, and nobody notices until someone looks
// for the reasoning. This test follows every relative Markdown link in CLAUDE.md, README.md, CONTRIBUTING.md and docs/*.md (not
// docs/audits/, those are snapshots) and checks file AND anchor.
// What it doesn't see: a reference in running text without a link ("see CLAUDE.md"). The search that belongs to moving a section catches that.

const ROOT = join(__dirname, "..", "..");

function docFiles(): string[] {
  const files = ["CLAUDE.md", "README.md", "CONTRIBUTING.md"];
  for (const f of readdirSync(join(ROOT, "docs"))) if (f.endsWith(".md")) files.push(`docs/${f}`);
  return files.filter((f) => existsSync(join(ROOT, f)));
}

const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");

/**
 * The text without code blocks and without inline code: examples there are no links. Fences are counted line by line, not by a
 * pattern over the whole file: the changelog carries quotes with indented fences, and a single odd fence would swallow everything after it with a pattern.
 */
function withoutCode(text: string): string {
  let inFence = false;
  const kept: string[] = [];
  for (const line of text.split("\n")) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) kept.push(line.replace(/`[^`\n]*`/g, ""));
  }
  return kept.join("\n");
}

/** The anchors GitHub generates for the headings of a Markdown file. */
function anchorsOf(text: string): Set<string> {
  const seen = new Map<string, number>();
  const anchors = new Set<string>();
  for (const line of withoutCode(text).split("\n")) {
    const m = line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/);
    if (!m) continue;
    const base = m[1]
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .trim()
      .replace(/\s/g, "-");
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    anchors.add(n === 0 ? base : `${base}-${n}`);
  }
  return anchors;
}

describe("Doku-Links", () => {
  const anchorCache = new Map<string, Set<string>>();
  const anchorsFor = (rel: string) => {
    if (!anchorCache.has(rel)) anchorCache.set(rel, anchorsOf(read(rel)));
    return anchorCache.get(rel)!;
  };

  it.each(docFiles())("%s: jeder relative Link führt zu einer Datei und einem vorhandenen Anker", (file) => {
    const broken: string[] = [];
    for (const m of withoutCode(read(file)).matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = m[1];
      if (/^(https?:|mailto:|tel:)/.test(target)) continue;

      const [path, anchor] = target.split("#");
      const resolved = path === "" ? file : relative(ROOT, resolve(ROOT, dirname(file), path)).replaceAll("\\", "/");
      if (!existsSync(join(ROOT, resolved))) {
        broken.push(`${target}: Datei ${resolved} fehlt`);
        continue;
      }
      if (anchor && resolved.endsWith(".md") && !anchorsFor(resolved).has(anchor.toLowerCase())) {
        broken.push(`${target}: Anker #${anchor} gibt es in ${resolved} nicht`);
      }
    }
    expect(broken, `${file}:\n  ${broken.join("\n  ")}`).toEqual([]);
  });

  it("der Anhang des Changelogs, auf den CLAUDE.md verweist, existiert", () => {
    // The reference stands in the working rules; here specifically because it carries the measurements that were cut from CLAUDE.md.
    expect(anchorsFor("docs/CHANGELOG-2026.md")).toContain("anhang-aus-claudemd-ausgelagert-am-2026-10-06");
    expect(read("CLAUDE.md")).toContain("docs/CHANGELOG-2026.md#anhang-aus-claudemd-ausgelagert-am-2026-10-06");
  });

  it("die Begründung gegen Embeddings steht in docs/SETUP.md, wie CLAUDE.md es sagt", () => {
    expect(read("CLAUDE.md")).toMatch(/Keine Embeddings, bewusst\.\*\*[\s\S]*docs\/SETUP\.md/);
    expect(read("docs/SETUP.md")).toMatch(/No embeddings, and that is a decision/);
    expect(read("docs/SETUP.md")).toMatch(/Only then reassess/);
  });
});
