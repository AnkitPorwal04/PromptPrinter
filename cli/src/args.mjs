import { sanitize } from "./text.mjs";

const COMMANDS = new Set(["login", "logout", "whoami", "mcp"]);
const LOCAL_OPTIONS = new Map([
  ["--model", "model"],
  ["--base-url", "baseUrl"],
]);

const isOption = (arg) => arg.startsWith("-");

/** Only the name of an option: a value after `=` can be a secret (`--api-key=...`) and must not reach the screen. */
const wrong = (key, arg) => {
  const name = isOption(arg) ? arg.split("=", 1)[0] : arg;
  return { action: "error", key, arg: sanitize(name) };
};
const surplus = (arg) => wrong(isOption(arg) ? "argUnknownOption" : "argExtra", arg);

/**
 * Reads the whole command line before anything else happens: no address, no session, no network. Help wins over
 * everything, also after a command, so that asking about a command never runs it.
 *
 * Returns `{ action }`: `help`, `version`, `start` (no command), `local` with `flags`, a command by its name, or `error`
 * with the message `key` and the argument it is about.
 */
export function readArgs(argv) {
  if (argv.includes("--help") || argv.includes("-h")) return { action: "help" };
  if (argv.includes("--version") || argv.includes("-v")) return { action: "version" };

  const [first, ...rest] = argv;
  if (first === undefined) return { action: "start" };
  if (first === "--local") return readLocalArgs(rest);
  if (first === "help") {
    const unknown = rest.find((arg) => !COMMANDS.has(arg));
    return unknown === undefined ? { action: "help" } : surplus(unknown);
  }
  if (!COMMANDS.has(first)) return wrong(isOption(first) ? "argUnknownOption" : "argUnknownCommand", first);
  return rest.length > 0 ? surplus(rest[0]) : { action: first };
}

/**
 * `--local [--model <name>] [--base-url <address>]`, also as `--model=<name>`. Anything else (including `--api-key`) is an
 * error.
 */
function readLocalArgs(args) {
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const eq = arg.indexOf("=");
    const name = eq === -1 ? arg : arg.slice(0, eq);
    if (!LOCAL_OPTIONS.has(name)) return surplus(arg);
    const value = eq === -1 ? args[++i] : arg.slice(eq + 1);
    if (value === undefined || value.trim() === "" || value.startsWith("--")) return wrong("argMissingValue", name);
    flags[LOCAL_OPTIONS.get(name)] = value;
  }
  return { action: "local", flags };
}
