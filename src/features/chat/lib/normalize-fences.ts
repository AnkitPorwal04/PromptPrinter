// Repairs a code block that the model closes on the same line.
//
// glm-4.5-air regularly ends the prompt block like this:
//
//   ```text
//   …for booking requests.```
//
// CommonMark recognises a closing fence only on a line of its own. The block then stays open until the end of the reply, the three
// backticks are visible in the prompt, and "Copy prompt" copies them into the AI. "Save" was never affected: extractPrompt
// (saved-prompts.ts) searches with a regex that also finds the end in the middle of a line, so copying and saving delivered
// different texts.
//
// The repair: inside an open block, split a line that ends in at least as many backticks as the block opened with into content and
// a closing line of its own. Only inside an open block, so ordinary running text with backticks stays untouched.

const OPENING_FENCE = /^ {0,3}(`{3,}|~{3,})/;

export function normalizeFences(markdown: string): string {
  const lines = markdown.split("\n");
  const out: string[] = [];
  // The opening fence character with its length while a block is open.
  let open: { char: string; length: number } | null = null;

  for (const line of lines) {
    if (!open) {
      const match = line.match(OPENING_FENCE);
      if (match) open = { char: match[1][0], length: match[1].length };
      out.push(line);
      continue;
    }

    const trimmed = line.trim();
    const run = fenceRun(trimmed, open.char);

    if (run >= open.length && run === trimmed.length) {
      // Eine regulaere Schlusszeile.
      open = null;
      out.push(line);
    } else if (run >= open.length && open.char === "`") {
      // Content plus fence on the same line: split into two lines.
      out.push(line.replace(/\s*`+\s*$/, ""));
      out.push("`".repeat(open.length));
      open = null;
    } else {
      out.push(line);
    }
  }

  return out.join("\n");
}

/** How many `char` stand at the end of `text`. */
function fenceRun(text: string, char: string): number {
  let count = 0;
  for (let i = text.length - 1; i >= 0 && text[i] === char; i--) count++;
  return count;
}
