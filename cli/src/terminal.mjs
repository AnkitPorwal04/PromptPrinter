// What the terminal can do. One place, so colour, Unicode and width are decided the same everywhere.
const ACCENT = "38;2;140;201;242"; // the brand's --accent (hsl 204 80% 75%, Finn's blue)

export function detectTerminal(stream = process.stdout, env = process.env, platform = process.platform) {
  const isTTY = Boolean(stream.isTTY);
  const dumb = env.TERM === "dumb";
  // https://no-color.org: set and non-empty means no colour.
  const color = isTTY && !dumb && !env.NO_COLOR;
  const locale = env.LC_ALL || env.LC_CTYPE || env.LANG || "";
  const unicode = !dumb && env.TERM !== "linux" && (platform === "win32" || /utf-?8/i.test(locale));
  const paint = (code) => (text) => (color ? `\u001b[${code}m${text}\u001b[0m` : text);
  return {
    isTTY,
    unicode,
    color,
    get columns() {
      return stream.columns || 80;
    },
    /** Width for wrapped text. Nothing is wrapped into a file or pipe. */
    get wrapWidth() {
      return isTTY ? Math.max(20, (stream.columns || 80) - 2) : Infinity;
    },
    accent: paint(ACCENT),
    dim: paint("2"),
    /** Jumps to the start of the line and clears it, only in a real terminal. */
    clearLine: isTTY ? "\r\u001b[K" : "",
  };
}
