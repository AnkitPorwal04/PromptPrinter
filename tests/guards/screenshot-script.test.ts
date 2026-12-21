import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// scripts/take-screenshots.mjs meldet sich über das echte Anmeldeformular an. Es läuft nur von Hand gegen einen
// laufenden Server, ein umbenanntes Feld fiele also erst dort auf: dieser Test hält die Selektoren am Formular fest.

const script = readFileSync("scripts/take-screenshots.mjs", "utf8");
const form = readFileSync("src/features/auth/components/sign-in-experience.tsx", "utf8");

describe("Screenshot-Skript", () => {
  const typed = [...script.matchAll(/loginPage\.type\("#([\w-]+)",\s*(EMAIL|PASSWORD)\b/g)].map((m) => [m[2], m[1]]);

  it("füllt Adresse und Passwort", () => {
    expect(typed.map(([value]) => value)).toEqual(["EMAIL", "PASSWORD"]);
  });

  it.each(typed)("das Feld für %s (#%s) gibt es im Anmeldeformular", (_value, id) => {
    expect(form).toContain(`id="${id}"`);
  });

  it("schickt das Formular über seinen Absende-Knopf ab", () => {
    expect(script).toContain(`loginPage.click('button[type="submit"]')`);
    expect(form).toContain('type="submit"');
  });
});

// The script opens app addresses by hand too: one without a page only shows up as a "not found" picture. Every
// address it opens has to be a page under src/app/ with exactly that path. Route groups like (app) don't count as a
// segment, and a dynamic or catch-all page doesn't count as the page, since the catch-alls answer unknown paths.
function staticPages(): Set<string> {
  const pages = readdirSync("src/app", { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file === "page.tsx" || file.endsWith("/page.tsx"))
    .map((file) => file.split("/").slice(0, -1).filter((segment) => !/^\(.*\)$/.test(segment)))
    .filter((segments) => !segments.some((segment) => segment.startsWith("[")));
  return new Set(pages.map((segments) => `/${segments.join("/")}`));
}

describe("Screenshot script addresses", () => {
  const opened = [...new Set([...script.matchAll(/`\$\{APP\}(\/[^`]*)`/g)].map((m) => m[1]))];
  const pages = staticPages();

  it("finds the addresses the script opens", () => {
    expect(opened).toContain("/");
    expect(opened).toContain("/chats/new");
  });

  it.each(opened)("%s is a page under src/app/", (path) => {
    expect(pages, `no page for ${path} under src/app/`).toContain(path);
  });

  it("numbers its files 01, 02, ... in the order it saves them, each name once", () => {
    const names = [...script.matchAll(/shot\(\w+, "([\w-]+)"\)/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names).size).toBe(names.length);
    expect(names.map((name) => name.slice(0, 3))).toEqual(names.map((_, i) => `${String(i + 1).padStart(2, "0")}-`));
  });
});
