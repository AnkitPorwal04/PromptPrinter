import { spawn as nodeSpawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { basename, extname, resolve, win32 } from "node:path";

// The same marker as the Markdown download on the web (shared/lib/ai-marker.ts in the main repo).
const AI_GENERATED_MARKER = "<!-- ai-generated: true; generator: PromptPrinter (Finn) -->";
// Generous: a cold PowerShell start took over ten seconds on a CI machine.
const CLIPBOARD_TIMEOUT_MS = 30_000;

// On Windows with a fixed path: a program without a path is looked up by Node in the working directory first, and a
// foreign powershell.exe or rundll32.exe can sit there (the program often runs in someone else's project).
const system32 = (env) => win32.join(env.SystemRoot ?? "C:\\Windows", "System32");

// Windows via PowerShell instead of clip.exe: clip keeps a byte-order mark as an invisible character in the prompt, and
// without it guesses the encoding wrong (a single "ä" arrives broken). The text is never in the command; it comes as UTF-8
// over stdin.
const WINDOWS_SET_CLIPBOARD = [
  "-NoProfile",
  "-NonInteractive",
  "-Command",
  "[Console]::InputEncoding=[Text.UTF8Encoding]::new($false); Set-Clipboard -Value ([Console]::In.ReadToEnd())",
];

function clipboardCandidates(platform, env) {
  if (platform === "win32") {
    return [{ command: win32.join(system32(env), "WindowsPowerShell", "v1.0", "powershell.exe"), args: WINDOWS_SET_CLIPBOARD }];
  }
  if (platform === "darwin") return [{ command: "pbcopy", args: [] }];
  return [
    ...(env.WAYLAND_DISPLAY ? [{ command: "wl-copy", args: [] }] : []),
    { command: "xclip", args: ["-selection", "clipboard"] },
    { command: "xsel", args: ["--clipboard", "--input"] },
    // WSL: Linux, but the clipboard belongs to Windows.
    { command: "powershell.exe", args: WINDOWS_SET_CLIPBOARD },
  ];
}

function pipeTo(candidate, data, spawn) {
  return new Promise((resolvePromise) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise(ok);
    };
    // No `shell`: the prompt only goes through stdin, none of it is read as a command.
    const child = spawn(candidate.command, candidate.args, { stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
    const timer = setTimeout(() => {
      child.kill();
      finish(false);
    }, CLIPBOARD_TIMEOUT_MS);
    child.on("error", () => finish(false));
    child.on("close", (code) => finish(code === 0));
    child.stdin.on("error", () => {});
    child.stdin.end(data);
  });
}

export async function copyToClipboard(text, { platform = process.platform, env = process.env, spawn = nodeSpawn } = {}) {
  for (const candidate of clipboardCandidates(platform, env)) {
    if (await pipeTo(candidate, Buffer.from(text, "utf8"), spawn)) return true;
  }
  return false;
}

/**
 * Saves a prompt as Markdown. Without a name one is made from date and time, and an existing file is never overwritten
 * (`wx`): with a name the caller gets `exists` back, without one it counts on.
 */
export async function savePrompt(prompt, { name, cwd = process.cwd(), now = new Date() } = {}) {
  const content = `${AI_GENERATED_MARKER}\n\n${prompt}\n`;
  if (name) {
    const path = resolve(cwd, extname(name) ? name : `${name}.md`);
    try {
      await writeFile(path, content, { flag: "wx" });
      return { kind: "saved", path };
    } catch (err) {
      if (err.code === "EEXIST") return { kind: "exists", path };
      return { kind: "failed", reason: err.message };
    }
  }
  const stamp = now.toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  for (let n = 1; n < 100; n++) {
    const path = resolve(cwd, `prompt-${stamp}${n > 1 ? `-${n}` : ""}.md`);
    try {
      await writeFile(path, content, { flag: "wx" });
      return { kind: "saved", path, name: basename(path) };
    } catch (err) {
      if (err.code !== "EEXIST") return { kind: "failed", reason: err.message };
    }
  }
  return { kind: "failed", reason: "too many files" };
}

/** Opens an address in the browser. Fails silently: the address is in the terminal anyway. */
export function openBrowser(url, { platform = process.platform, env = process.env, spawn = nodeSpawn } = {}) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  const [command, args] =
    platform === "win32"
      ? [win32.join(system32(env), "rundll32.exe"), ["url.dll,FileProtocolHandler", parsed.href]]
      : platform === "darwin"
        ? ["open", [parsed.href]]
        : ["xdg-open", [parsed.href]];
  try {
    const child = spawn(command, args, { stdio: "ignore", detached: true, windowsHide: true });
    child.on("error", () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}
