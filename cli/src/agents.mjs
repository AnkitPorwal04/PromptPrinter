import { spawn as nodeSpawn } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { delimiter, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";

/**
 * `/an claude` and `/an codex`: starts the agent in the same terminal with the prompt as its first message. Both take it
 * as an argument (`claude "<prompt>"`, `codex "<prompt>"`, per their help). `--` comes first: a prompt starting with "-"
 * would otherwise be an option of the agent.
 *
 * Never started through a shell. The prompt comes from the model, and a shell would read `&`, `|`, `%VAR%` or `$(…)` in it
 * as commands. On Windows, though, `claude` and `codex` after `npm install -g` are `.cmd` files that only cmd.exe can run.
 * So this module reads from the `.cmd` file which script it starts (npm's "cmd-shim" form) and starts that script with
 * Node directly. If it does not know the form, it starts nothing and says so.
 */
export const AGENTS = {
  claude: { command: "claude", name: "Claude Code", install: "https://docs.claude.com/en/docs/claude-code/setup" },
  codex: { command: "codex", name: "Codex", install: "https://github.com/openai/codex" },
};

// Windows limits a command line to 32,767 characters; quotes in the prompt are doubled when passed.
const MAX_WINDOWS_PROMPT_CHARS = 12_000;
const SCRIPT = /\.(?:c|m)?js$/i;
const SHIM_TARGET = /"%~?dp0%?\\([^"%]+)"\s+%\*/g;

/**
 * Looks the command up on PATH like a shell would, but only in absolute directories: an empty or relative entry means
 * "the current directory", where a foreign `claude.exe` could sit. On Windows only files with an extension from PATHEXT
 * count; the extensionless file npm places next to it is a script for sh.
 */
export async function findOnPath(command, { env = process.env, platform = process.platform } = {}) {
  const dirs = (env.PATH ?? env.Path ?? "").split(platform === "win32" ? ";" : delimiter).filter((dir) => dir && isAbsolute(dir));
  const extensions =
    platform === "win32"
      ? (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean).map((ext) => ext.toLowerCase())
      : [""];
  for (const dir of dirs) {
    for (const ext of extensions) {
      const file = join(dir, `${command}${ext}`);
      try {
        const info = await stat(file);
        if (info.isFile() && (platform === "win32" || info.mode & 0o111)) return file;
      } catch {
      }
    }
  }
  return null;
}

/**
 * How the agent is started without a shell: `{ command, args }`, or `{ kind: "unsupported" }` for a file only a shell could
 * run. The arguments are a list; the prompt is one of them and never gets joined into a command.
 */
export async function launchPlan(file, prompt, { platform = process.platform, node = process.execPath } = {}) {
  const ext = extname(file).toLowerCase();
  if (platform === "win32" && (ext === ".cmd" || ext === ".bat")) {
    const target = await shimTarget(file);
    if (!target) return { kind: "unsupported", file };
    if (SCRIPT.test(target)) return { kind: "ok", command: node, args: [target, "--", prompt] };
    if (extname(target).toLowerCase() === ".exe") return { kind: "ok", command: target, args: ["--", prompt] };
    return { kind: "unsupported", file };
  }
  if (platform === "win32" && ext !== ".exe" && ext !== ".com") return { kind: "unsupported", file };
  return { kind: "ok", command: file, args: ["--", prompt] };
}

// npm's `.cmd` file ends with `"%_prog%"  "%dp0%\node_modules\…\cli.js" %*` (script) or `"%dp0%\…\x.exe" %*`.
// Only this target is read, and only if it lies in the file's directory or below and exists.
async function shimTarget(file) {
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return null;
  }
  const matches = [...text.matchAll(SHIM_TARGET)];
  if (matches.length === 0) return null;
  const base = dirname(file);
  const target = resolve(base, matches[matches.length - 1][1].replaceAll("\\", "/"));
  const inside = relative(base, target);
  if (!inside || inside.startsWith("..") || isAbsolute(inside)) return null;
  try {
    return (await stat(target)).isFile() ? target : null;
  } catch {
    return null;
  }
}

/** Whether the prompt fits as an argument on this platform. */
export function fitsCommandLine(prompt, platform = process.platform) {
  return platform !== "win32" || prompt.length <= MAX_WINDOWS_PROMPT_CHARS;
}

/**
 * Starts the agent in the same terminal and waits until it ends. `shell: false` is explicit: it is the barrier `/an` rests
 * on. Returns the exit code or throws if the start fails.
 */
export function runAgent(plan, { spawn = nodeSpawn, stdio = "inherit", cwd = process.cwd(), env = process.env } = {}) {
  return new Promise((resolvePromise, reject) => {
    let child;
    try {
      child = spawn(plan.command, plan.args, { stdio, cwd, env, shell: false, windowsHide: false });
    } catch (err) {
      reject(err);
      return;
    }
    child.once("error", reject);
    child.once("exit", (code, signal) => resolvePromise(code ?? (signal ? 1 : 0)));
  });
}
