import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// A code block in a help article (`<pre>`, such as the command for Claude Code in "Terminal and MCP" or the lines for .env.local in
// "Self-hosting") is wider than a phone. Without its own scrolling it widens the whole page (measured at 375 px: 357 and 574 px).
// The help's prose must therefore let it scroll inside itself.

const source = readFileSync(join(__dirname, "docs-shell.tsx"), "utf8");

describe("DocsShell: Codeblöcke", () => {
  it("lassen lange Zeilen im Block scrollen statt die Seite zu verbreitern", () => {
    expect(source).toContain("[&_pre]:overflow-x-auto");
  });

  it("geben dem Code im Block keinen zweiten Rahmen", () => {
    expect(source).toContain("[&_pre_code]:border-0");
  });
});
