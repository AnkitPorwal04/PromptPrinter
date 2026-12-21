import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Tailwind 4 (docs/UPGRADES-2026-10.md): things that were silently lost in the migration or could have been, and that no other
// test sees because they stand out only in the shipped CSS. The computed styles of 19 public pages (light, dark, desktop, phone) were measured before and after.

const ROOT = join(__dirname, "..", "..");
const css = readFileSync(join(ROOT, "src", "app", "globals.css"), "utf8").replace(/\r\n/g, "\n");

describe("Tailwind 4", () => {
  it("lädt Tailwind per @import, nicht mehr per @tailwind-Direktive", () => {
    expect(css).toMatch(/@import ['"]tailwindcss['"];/);
    expect(css).not.toMatch(/@tailwind (base|components|utilities)/);
  });

  it("hat keine tailwind.config.ts mehr, die Theme steht in @theme", () => {
    expect(existsSync(join(ROOT, "tailwind.config.ts"))).toBe(false);
    expect(css).toMatch(/@theme\s*\{/);
    expect(css).toMatch(/@custom-variant dark/);
  });

  // Lightning CSS (the translator in Tailwind 4) adds the -webkit prefix itself. If it stands handwritten NEXT TO the line without
  // prefix, it emitted only the prefixed one: in Chrome and Firefox the blur of .glass-strong (the start page's hero window) vanished, without error, visible only in the built CSS.
  it("schreibt backdrop-filter ohne handgeschriebenes -webkit-Paar", () => {
    expect(css).not.toMatch(/-webkit-backdrop-filter/);
    expect(css).toMatch(/\.glass-strong\s*\{[^}]*\bbackdrop-filter:/);
  });

  // Tailwind 3 set buttons to cursor: pointer, Tailwind 4 to default.
  it("stellt den Zeiger auf Knöpfen wieder her", () => {
    expect(css).toMatch(/button,\s*\[role="button"\]\s*\{\s*cursor:\s*pointer;/);
    expect(css).toMatch(/:disabled\s*\{\s*cursor:\s*default;/);
  });

  it("hat tailwindcss-animate nicht mehr, die Menü-Animation ist eigen", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })).not.toContain("tailwindcss-animate");
    expect(css).toMatch(/--animate-menu-in:/);
    expect(css).toMatch(/@keyframes menu-in/);
    const navbar = readFileSync(join(ROOT, "src", "features", "marketing", "components", "navbar.tsx"), "utf8");
    expect(navbar).toContain("motion-safe:animate-menu-in");
    expect(navbar).not.toMatch(/animate-in|slide-in-from/);
  });
});
