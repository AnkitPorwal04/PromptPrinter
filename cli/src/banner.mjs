// The start banner. Only full blocks (█) and spaces: box-drawing characters (╔═╝) fall apart into single strokes in
// Windows Terminal and some fonts, while full blocks render as a solid area in every terminal. Five rows high; on one
// line from 71 columns, in two lines below that, only the name under 60. From 101 columns and with colour, Finn sits to
// the left. The font and image are built into the program: no dependency for a picture.
const FONT = {
  P: ["####", "#  #", "####", "#   ", "#   "],
  R: ["####", "#  #", "####", "# # ", "#  #"],
  O: ["####", "#  #", "#  #", "#  #", "####"],
  M: ["#   #", "## ##", "# # #", "#   #", "#   #"],
  T: ["#####", "  #  ", "  #  ", "  #  ", "  #  "],
  I: ["###", " # ", " # ", " # ", "###"],
  N: ["#   #", "##  #", "# # #", "#  ##", "#   #"],
  E: ["####", "#   ", "### ", "#   ", "####"],
};

function word(text) {
  return FONT.P.map((_, row) =>
    [...text].map((letter) => FONT[letter][row]).join(" ").replaceAll("#", "█").trimEnd()
  );
}

const PROMPT = word("PROMPT");
const PRINTER = word("PRINTER");
const WORD_GAP = "   ";
const width = (lines) => Math.max(...lines.map((line) => [...line].length));

export const BANNER_WIDTH = width(PROMPT) + WORD_GAP.length + width(PRINTER);
const MIN_COLUMNS = 60;

// Finn, the mascot, from half blocks: two pixels per character, foreground colour on top, background below. Modelled on the
// mascot in the main repo: light-blue body, light belly, dorsal fin top left, tail bottom left, snout to the right, big
// eye with a highlight, cheek. Colour only; without it, it is a blob.
const FINN_COLORS = {
  O: "31;61;115", // Umriss
  B: "104;178;226", // body
  L: "160;214;242", // highlight on the head
  W: "236;246;251", // Bauch
  E: "18;34;68", // Auge
  H: "255;255;255", // eye highlight
  C: "168;190;220", // Wange
  D: "62;130;192", // Flossen
};
const FINN = [
  "...........OOOOOOO..........",
  "..OOO....OOBBBBBBBOO........",
  ".ODDDO..OBBBBBBBBBBBO.......",
  ".ODDDDOOBBBBBLLLBBBBBO......",
  "..ODDDOBBBBBBBBBBBBBBO......",
  "...OODBBBBBBBBBBBBBBBBO.....",
  "....OBBBBBBBBBBBBBBEBBBOOOO.",
  "....OBBBBBEEEBBBBBBBBBBBBBBO",
  "...OBBBBBEEEHEBBBBBBBBBBBBBO",
  "...OBBBBBEEEEEBBBOBBBBBBBBO.",
  "...OBBBBBBEEEBBBBBOOOOOOOO..",
  "...OBBBCCCBBBBBBBBWWWWWWO...",
  "...OBBBCCCBBBBBBWWWWWWWO....",
  "...OBBBBBBBBBBBWWWWWWWWO.ODO",
  "...OBBBBBBBBBBWWWWWWWWWOODDO",
  "...OBBBBBBBBBWWWWWWWWWWODDO.",
  "...OBBBBBBBBWWWWWWWWWWOOOO..",
  "...OBBBBBBBWWWWWWWWWWO......",
  "....OBBBBBBWWWWWWWWWO.......",
  "..OOOBBBBBBBWWWWWWOO........",
  ".ODDDOOBBBBBBBBOOO..........",
  "ODDDDDOOOOOOOOO.............",
  ".OOOOO......................",
];
export const FINN_WIDTH = FINN[0].length;
const FINN_GAP = "  ";
const FINN_COLUMNS = FINN_WIDTH + FINN_GAP.length + BANNER_WIDTH + 2;

function finnRows() {
  const rows = [];
  for (let y = 0; y < FINN.length; y += 2) {
    let row = "";
    for (let x = 0; x < FINN_WIDTH; x++) {
      const top = FINN_COLORS[FINN[y][x]];
      const bottom = FINN_COLORS[FINN[y + 1]?.[x]];
      if (top && bottom) row += `\u001b[38;2;${top};48;2;${bottom}m▀\u001b[0m`;
      else if (top) row += `\u001b[38;2;${top}m▀\u001b[0m`;
      else if (bottom) row += `\u001b[38;2;${bottom}m▄\u001b[0m`;
      else row += " ";
    }
    rows.push(row);
  }
  return rows;
}

/**
 * The image only fits a real terminal that shows Unicode and has at least 60 columns; otherwise only name and version.
 * "PROMPT" in Finn's blue, "PRINTER" in the base colour, as in the logo. With Finn, the lettering is centred at his
 * height, the version below it.
 */
export function banner(term, version) {
  const plain = `PromptPrinter ${version}`;
  if (!term.isTTY || !term.unicode || term.columns < MIN_COLUMNS) return plain;
  const pad = width(PROMPT);
  const oneLine = PROMPT.map((line, row) => `${term.accent(line.padEnd(pad))}${WORD_GAP}${PRINTER[row]}`);
  if (term.color && term.columns >= FINN_COLUMNS) {
    const finn = finnRows();
    const top = Math.floor((finn.length - oneLine.length - 2) / 2);
    const right = (row) =>
      row >= top && row < top + oneLine.length ? oneLine[row - top] : row === top + oneLine.length + 1 ? term.dim(plain) : "";
    return finn.map((row, i) => `${row}${FINN_GAP}${right(i)}`.trimEnd()).join("\n");
  }
  const lines =
    term.columns >= BANNER_WIDTH + 2
      ? oneLine.map((line) => line.trimEnd())
      : [...PROMPT.map((line) => term.accent(line)), "", ...PRINTER];
  return `${lines.join("\n")}\n\n${term.dim(plain)}`;
}
