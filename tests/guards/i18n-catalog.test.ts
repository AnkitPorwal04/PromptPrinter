import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { LOCALES } from "@/shared/i18n/locales";
import { messagesFor } from "@/server/i18n";
import { de } from "@/shared/i18n/messages/de";

// What TypeScript can NOT check on the dictionaries.
// The type `Messages` enforces that every language has every key. But it says nothing about the content: a translation that
// forgets "{count}" or translates "{name}" to "{nom}" compiles, and the screen then shows an empty spot or a raw placeholder. This
// guard checks that for every language in LOCALES against German.

type Tree = { [key: string]: string | string[] | Tree };

function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") return [[path, value]] as [string, string][];
    if (Array.isArray(value)) return value.map((v, i) => [`${path}[${i}]`, v] as [string, string]);
    return leaves(value, path);
  });
}

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

describe("i18n-Wörterbücher", () => {
  const reference = new Map(leaves(de as unknown as Tree));

  it.each(LOCALES.filter((l) => l !== "de"))(
    "%s nutzt in jedem Text dieselben Platzhalter wie Deutsch",
    (locale) => {
      const wrong: string[] = [];
      for (const [path, text] of leaves(messagesFor(locale) as unknown as Tree)) {
        const expected = reference.get(path);
        if (expected === undefined) continue;
        if (placeholders(text).join() !== placeholders(expected).join()) {
          wrong.push(`${path}: "${text}" (erwartet: ${placeholders(expected).join(", ") || "keine"})`);
        }
      }
      expect(wrong, "Platzhalter weichen vom deutschen Original ab").toEqual([]);
    }
  );

  it.each(LOCALES.filter((l) => l !== "de"))("%s hat keinen leeren Text", (locale) => {
    const empty = leaves(messagesFor(locale) as unknown as Tree)
      .filter(([, text]) => text.trim().length === 0)
      .map(([path]) => path);
    expect(empty).toEqual([]);
  });

  it("nur der Server lädt die Wörterbücher der anderen Sprachen", () => {
    // A client component that imports a foreign dictionary pulls it into the bundle for every user. The way into the browser is the I18nProvider, which gets only the active language.
    const src = join(process.cwd(), "src");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
          const text = readFileSync(full, "utf8");
          const importsForeign = /from "@\/shared\/i18n\/messages\/(?!de")[a-z]{2}"/.test(text);
          if (importsForeign && !full.includes(join("src", "shared", "i18n", "messages")) && !full.endsWith(join("src", "server", "i18n.ts"))) {
            offenders.push(relative(process.cwd(), full));
          }
        }
      }
    };
    walk(src);
    expect(offenders).toEqual([]);
  });
});
