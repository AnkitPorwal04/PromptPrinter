import { describe, expect, it } from "vitest";
import { selectSignalFiles as viaGithub, summarizeTree as summaryViaGithub } from "./github";
import { selectSignalFiles, summarizeTree } from "./github-select";

// The selection lives in github-select.ts, split out of github.ts for file size. github.select.test.ts checks the edges
// through github.ts; this one checks that github.ts passes on the same set (no second copy) and that the file also stands alone.

describe("github-select.ts", () => {
  it("github.ts reicht dieselben Funktionen weiter, keine Kopie", () => {
    expect(viaGithub).toBe(selectSignalFiles);
    expect(summaryViaGithub).toBe(summarizeTree);
  });

  it("wählt aus Pfaden die Signaldateien, Manifest vor README", () => {
    expect(selectSignalFiles(["README.md", "src/a.ts", "package.json"])).toEqual(["package.json", "README.md"]);
  });

  it("verdichtet Pfade zu Verzeichnissen und Dateitypen", () => {
    expect(summarizeTree(["src/app/a.ts", "README.md"])).toBe(
      "Verzeichnisse: (root) (1), src/app (1)\nDateitypen: .ts 1, .md 1"
    );
  });
});
