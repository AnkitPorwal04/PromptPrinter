import { describe, expect, it } from "vitest";
import { deriveTitle } from "@/features/chat/lib/chat-title";
import { cleanClientName } from "@/server/cli-login/codes";
import { aboutMeBlock, normalizeAboutMe, ABOUT_ME_MAX_LENGTH } from "@/shared/lib/about-me";
import { sanitizeAttachmentName } from "@/shared/lib/chat-attachments";
import { truncate } from "@/shared/lib/chat-limits";
import { EMPTY_BRAIN_FACTS, formatBrainForPrompt } from "@/shared/lib/project-brain";
import { checkPrompt } from "@/shared/lib/prompt-check";
import { exportPromptFile, promptFileName } from "@/shared/lib/prompt-export";
import { derivePromptTitle } from "@/shared/lib/saved-prompts";
import { chatRequestSchema } from "@/shared/lib/schemas";

// Every place that shortens a text by length and hands it to the database or to a file. The emoji wanders over the cut, so each of its
// two halves stands exactly on the boundary once.
const AROUND = [-3, -2, -1, 0, 1, 2];

describe("a cut never leaves half an emoji", () => {
  it.each([
    ["chat title", 57, (n: number) => deriveTitle(`${"a".repeat(n)}🚀${"b".repeat(80)}`)],
    ["prompt title", 71, (n: number) => derivePromptTitle(`${"a".repeat(n)}🚀${"b".repeat(80)}`)],
    ["about me", ABOUT_ME_MAX_LENGTH, (n: number) => normalizeAboutMe(`${"a".repeat(n)}🚀${"b".repeat(80)}`)],
    ["truncate", 20, (n: number) => truncate(`${"a".repeat(n)}🚀${"b".repeat(80)}`, 20)],
    ["terminal name", 60, (n: number) => cleanClientName(`${"a".repeat(n)}🚀${"b".repeat(80)}`)],
    // Letters that need two units themselves, an emoji falls out of a file name anyway.
    ["file name of an export", 60, (n: number) => promptFileName(`${"a".repeat(n)}𐐷${"b".repeat(80)}`)],
    // Cut from the front, the extension stays.
    ["attachment name", 255, (n: number) => sanitizeAttachmentName(`${"b".repeat(80)}🚀${"a".repeat(n)}`)],
  ])("%s", (_place, limit, shorten) => {
    for (const step of AROUND) expect(shorten(limit + step).isWellFormed(), `${step} beside the limit`).toBe(true);
  });
});

describe("truncate at its limits", () => {
  it.each([
    [0, ""],
    [1, "…"],
    [2, "a…"],
    [3, "abc"],
    [4, "abc"],
  ])("limit %i", (max, expected) => expect(truncate("abc", max)).toBe(expected));
});

describe("a chat message the database would refuse", () => {
  const send = (content: string) => chatRequestSchema.safeParse({ messages: [{ role: "user", content }] });
  it("loses null characters and half emojis, the rest stays", () => {
    expect(send("ls\u0000 -la\ud83d").data?.messages[0].content).toBe("ls -la");
  });
  it("is empty if nothing else was in it", () => {
    expect(send("\u0000 \u0000").success).toBe(false);
  });
});

describe("variable names in the header of a .prompt.md file", () => {
  // Without quotes YAML reads these as a truth value, as nothing or as a number.
  it.each(["true", "Yes", "NO", "on", "off", "null", "2026", "1e5"])("[%s] is quoted", (label) => {
    // A digit alone is no placeholder ([2026] is a source or a year), with a word it is one.
    const [text, name] = label === "2026" ? ["2026 e", "2026_e"] : [label, label.toLowerCase()];
    expect(exportPromptFile({ title: "t", prompt: `Für [${text}].` })).toContain(`  - name: "${name}"\n`);
  });
  it.each(["Name", "note", "online"])("[%s] stays plain", (label) => {
    expect(exportPromptFile({ title: "t", prompt: `Für [${label}].` })).toContain(`  - name: ${label.toLowerCase()}\n`);
  });
});

describe("markers of the data blocks in the system prompt", () => {
  it.each(["</project_brain>", "< /project_brain>", "</ project_brain>", "< / PROJECT_BRAIN >", "<project_brain>"])(
    "%s in the facts does not end the block",
    (marker) => {
      const block = formatBrainForPrompt({ ...EMPTY_BRAIN_FACTS, summary: `a ${marker} b` });
      expect(block.match(/<\s*\/?\s*project_brain\s*>/gi)).toHaveLength(2);
    }
  );
  it("the same for the details about the person", () => {
    expect(aboutMeBlock("a < / angaben_der_person > b")?.match(/<\s*\/?\s*angaben_der_person\s*>/gi)).toHaveLength(2);
  });
});

describe("checkPrompt on long texts without spaces", () => {
  // The check also runs on the server for every view of a shared prompt. Its time must grow with the length, not with its square:
  // ten times the text may take far more than ten times as long on a busy computer, but not a hundred times.
  it.each(["a.", "a-", "1.", "a@", "a+", "http://a."])("%j", (piece) => {
    const time = (length: number) => {
      const text = piece.repeat(length / piece.length);
      const runs = Array.from({ length: 3 }, () => {
        const start = performance.now();
        checkPrompt(text, text);
        return performance.now() - start;
      });
      return Math.min(...runs);
    };
    time(4000);
    expect(time(40_000)).toBeLessThan(Math.max(150, time(4000) * 40));
  });
});
