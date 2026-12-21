import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Pins that framer-motion's animation engine doesn't move back into the first chunk.
// ─── Why a guard ──────────────────────────────────────────────────────────
// `motion.div` brings the whole engine (layout, dragging, all gestures), `m.div` under a `LazyMotion` only the shell and the
// functions of `domAnimation`. Lighthouse mobile measured live 380 ms total blocking time on the start page, the biggest single
// item was the framer-motion chunk with 1.2 s of execution (#135). A single new `motion.div` pulls the full engine back into the
// first chunk without anyone noticing: the page looks the same, it is only heavier.
// `domAnimation` has no `layout` and no `drag` (that would be `domMax`). Such an attribute on an `m.*` would do nothing, without an error message. So that is forbidden too.

const ROOT = join(process.cwd(), "src");

function sourceFilesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFilesIn(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const files = sourceFilesIn(ROOT).map((file) => ({
  name: relative(process.cwd(), file).replace(/\\/g, "/"),
  source: readFileSync(file, "utf8"),
}));

describe("LazyMotion", () => {
  it("findet die Quelldateien", () => {
    expect(files.length).toBeGreaterThan(200);
  });

  it("importiert `motion` aus framer-motion nirgends, nur `m`", () => {
    const importsMotion = /import\s*\{[^}]*\bmotion\b[^}]*\}\s*from\s*"framer-motion"/;
    const offenders = files.filter((f) => importsMotion.test(f.source)).map((f) => f.name);
    expect(
      offenders,
      `\`motion\` zieht die volle Engine in den ersten Chunk. Nimm \`m\` (LazyMotion in MotionShell):\n${offenders.join("\n")}`
    ).toEqual([]);
  });

  it("nutzt kein `motion.*` als JSX-Tag", () => {
    const offenders = files.filter((f) => /<\/?motion\./.test(f.source)).map((f) => f.name);
    expect(offenders, `Stattdessen <m.…>:\n${offenders.join("\n")}`).toEqual([]);
  });

  it("stellt im MotionShell ein LazyMotion mit domAnimation um den Baum", () => {
    const shell = files.find((f) => f.name === "src/shared/providers/motion-shell.tsx");
    expect(shell, "motion-shell.tsx fehlt").toBeDefined();
    expect(shell!.source).toMatch(/<LazyMotion\s+features=\{domAnimation\}>/);
  });

  it("nutzt keine Attribute, die nur `domMax` kennt (layout, layoutId, drag)", () => {
    // One attribute per line at the start of the line, that is how Prettier writes multi-line JSX.
    const domMaxOnly = /^\s+(?:layout|layoutId|layoutScroll|drag|dragConstraints)(?:=|\s*$|\s*\/?>)/m;
    const offenders = files
      .filter((f) => f.name.endsWith(".tsx") && domMaxOnly.test(f.source))
      .map((f) => f.name);
    expect(
      offenders,
      `domAnimation kennt kein layout und kein drag, das Attribut täte nichts:\n${offenders.join("\n")}`
    ).toEqual([]);
  });
});
