// Everything from the server is language-model text and ends up in a terminal. A terminal executes control sequences:
// they could overwrite the output, set the window title, or fill the clipboard in some terminals. So only sanitised text
// reaches the screen.
const ESCAPE_SEQUENCE = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\^_][^\u001b]*\u001b\\|[ -/]*[0-~])/g;
// Control characters except newline and tab, C1, and the direction marks that display text differently from how it is
// written.
const UNSAFE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g;

export function sanitize(text) {
  return text
    .replace(/\r\n/g, "\n")
    .replace(ESCAPE_SEQUENCE, "")
    .replace(UNSAFE, "");
}

/** Wraps a line at word boundaries. A word that does not fit is split hard. */
export function wrapLine(line, width) {
  if (!Number.isFinite(width) || width < 1) return [line];
  if ([...line].length <= width) return [line];
  const out = [];
  let current = "";
  for (const word of line.split(/(?<= )/)) {
    let rest = word;
    while ([...current].length + [...rest.trimEnd()].length > width) {
      if (current) {
        out.push(current.trimEnd());
        current = "";
        continue;
      }
      const chars = [...rest];
      out.push(chars.slice(0, width).join(""));
      rest = chars.slice(width).join("");
    }
    current += rest;
  }
  if (current.trimEnd()) out.push(current.trimEnd());
  return out;
}
