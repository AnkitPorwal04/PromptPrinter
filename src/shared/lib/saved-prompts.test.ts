import { describe, expect, it } from "vitest";
import {
  extractPrompt,
  derivePromptTitle,
  extractSavedPromptContents,
  mapSavedPromptRows,
} from "@/shared/lib/saved-prompts";

describe("extractPrompt", () => {
  it("returns the body of a single fenced block, trimmed", () => {
    const md = "Hier ist dein Prompt:\n\n```text\nDu bist ein Tutor.\n```";
    expect(extractPrompt(md)).toBe("Du bist ein Tutor.");
  });

  it("handles a language tag on the fence", () => {
    const md = "```sql\nselect 1;\n```";
    expect(extractPrompt(md)).toBe("select 1;");
  });

  // QA finding F-5: multiple fenced blocks used to get joined into one saved
  // "prompt", so an incidental second block (an example payload, a schema
  // sketch) silently became part of what got saved. These pin the selection
  // rule that replaced the join.
  describe("multiple fenced blocks (QA finding F-5)", () => {
    it("prefers the last ```text block over an earlier one, not joining them", () => {
      const md = "```text\nErste Fassung.\n```\nkuerzer bitte\n```text\nZweite, kuerzere Fassung.\n```";
      expect(extractPrompt(md)).toBe("Zweite, kuerzere Fassung.");
    });

    it("prefers a ```text block over an untagged incidental block, regardless of order", () => {
      const md = '```json\n{ "example": true }\n```\n\n```text\nDu bist ein hilfreicher Assistent.\n```';
      expect(extractPrompt(md)).toBe("Du bist ein hilfreicher Assistent.");
    });

    it("falls back to the longest block when nothing is tagged text", () => {
      const md = "```json\n{ \"a\": 1 }\n```\n\n```\nDies ist der eigentliche, deutlich laengere Prompt-Text.\n```";
      expect(extractPrompt(md)).toBe("Dies ist der eigentliche, deutlich laengere Prompt-Text.");
    });
  });

  it("returns null when there is no fenced block (e.g. a clarifying question)", () => {
    expect(extractPrompt("Welche Ziel-KI meinst du, Claude oder ChatGPT?")).toBeNull();
  });

  it("returns null for an empty fenced block", () => {
    expect(extractPrompt("```text\n\n```")).toBeNull();
  });

  it("preserves internal blank lines within a block", () => {
    const md = "```text\nRolle.\n\nAufgabe.\n```";
    expect(extractPrompt(md)).toBe("Rolle.\n\nAufgabe.");
  });

  describe("boundaries of the block choice", () => {
    const block = (lang: string, body: string) => ["```" + lang, body, "```"].join("\n");
    const reply = (...blocks: string[]) => blocks.join("\n\n");

    it("takes the only text block even when an untagged block is longer", () => {
      expect(extractPrompt(reply(block("text", "Short."), block("", "npm install something-long")))).toBe("Short.");
    });

    it("ignores an empty text block after the real one", () => {
      expect(extractPrompt(reply(block("text", "The prompt."), block("text", "")))).toBe("The prompt.");
    });

    it("keeps the longest block when a shorter one follows, and the first of two equal ones", () => {
      expect(extractPrompt(reply(block("", "the longer one"), block("", "short")))).toBe("the longer one");
      expect(extractPrompt(reply(block("", "aaaa"), block("", "bbbb")))).toBe("aaaa");
    });

    it("accepts a body of a single character", () => {
      expect(extractPrompt(block("text", "x"))).toBe("x");
    });
  });
});

describe("derivePromptTitle", () => {
  it("uses the first non-empty line", () => {
    expect(derivePromptTitle("Du bist ein Reise-Planer.\nMehr Text.")).toBe(
      "Du bist ein Reise-Planer."
    );
  });

  it("strips a leading markdown heading marker", () => {
    expect(derivePromptTitle("## Ziel\nDetails")).toBe("Ziel");
  });

  it("strips a leading list bullet", () => {
    expect(derivePromptTitle("- Schreibe eine E-Mail")).toBe("Schreibe eine E-Mail");
  });

  it("truncates an overly long first line with an ellipsis", () => {
    const long = "A".repeat(100);
    const title = derivePromptTitle(long);
    expect(title.endsWith("…")).toBe(true);
    expect(title.length).toBeLessThanOrEqual(72);
  });

  it("falls back to a generic label when there is no usable line", () => {
    expect(derivePromptTitle("   \n  \n")).toBe("Gespeicherter Prompt");
  });

  it("skips leading blank lines and accepts a single character", () => {
    expect(derivePromptTitle("\n   \nWrite a letter")).toBe("Write a letter");
    expect(derivePromptTitle("A")).toBe("A");
  });

  it("keeps 72 characters whole and cuts 73 to 72 with the ellipsis", () => {
    expect(derivePromptTitle("a".repeat(72))).toBe("a".repeat(72));
    expect(derivePromptTitle("a".repeat(73))).toBe("a".repeat(71) + "…");
  });
});

// QA finding F-7: SavePromptButton used to allow saving the same prompt
// arbitrarily often. This helper feeds it the set of already-saved contents
// so it can start disabled instead, without a DB migration or unique index.
describe("extractSavedPromptContents", () => {
  it("pulls the prompt string out of each row's outputs", () => {
    const rows = [
      { outputs: { prompt: "Erster Prompt.", title: "A" } },
      { outputs: { prompt: "Zweiter Prompt.", title: "B" } },
    ];
    expect(extractSavedPromptContents(rows)).toEqual(["Erster Prompt.", "Zweiter Prompt."]);
  });

  it("skips rows without a string prompt", () => {
    const rows = [
      { outputs: { title: "Kein Prompt-Feld" } },
      { outputs: null },
      { outputs: { prompt: 42 } },
    ];
    expect(extractSavedPromptContents(rows)).toEqual([]);
  });

  it("returns an empty array for no rows", () => {
    expect(extractSavedPromptContents([])).toEqual([]);
  });
});

// QA finding N-1: extracted out of results/page.tsx once /prompts (the
// project-independent library) needed the exact same row ->
// SavedPrompt mapping.
describe("mapSavedPromptRows", () => {
  it("maps a full row", () => {
    const rows = [
      {
        id: "g1",
        created_at: "2026-07-01T00:00:00Z",
        outputs: { prompt: "Du bist ein Tutor.", title: "sessionStartPrompt", target: "Cursor" },
      },
    ];
    expect(mapSavedPromptRows(rows)).toEqual([
      {
        id: "g1",
        title: "sessionStartPrompt",
        content: "Du bist ein Tutor.",
        createdAt: "2026-07-01T00:00:00Z",
      },
    ]);
  });

  it("falls back to a generic title when it is missing", () => {
    const rows = [{ id: "g1", created_at: "2026-07-01T00:00:00Z", outputs: { prompt: "Text." } }];
    expect(mapSavedPromptRows(rows)).toEqual([
      {
        id: "g1",
        title: "Gespeicherter Prompt",
        content: "Text.",
        createdAt: "2026-07-01T00:00:00Z",
      },
    ]);
  });

  it("drops a row with no usable prompt text", () => {
    const rows = [
      { id: "g1", created_at: "2026-07-01T00:00:00Z", outputs: { title: "Kein Prompt" } },
      { id: "g2", created_at: "2026-07-01T00:00:00Z", outputs: null },
      { id: "g3", created_at: "2026-07-01T00:00:00Z", outputs: { prompt: "   " } },
    ];
    expect(mapSavedPromptRows(rows)).toEqual([]);
  });

  it("keeps a prompt of one character and drops one of only spaces", () => {
    const row = (id: string, prompt: string) => ({ id, created_at: "2026-01-01", outputs: { prompt, title: "T" } });
    expect(mapSavedPromptRows([row("a", "x"), row("b", "   ")]).map((p) => p.id)).toEqual(["a"]);
  });
});
