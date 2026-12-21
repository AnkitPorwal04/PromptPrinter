// Which files PromptPrinter accepts at all, and as what.
//
// Moved here from project-files.ts when the chat got attachments: two features need the same list, and features may not import
// each other. The size limits stay where they are mirrored (project-files.ts for project files, chat-limits.ts for chat
// attachments): they differ per purpose, the question "which kind of file is this" doesn't.
//
// project-files.ts re-exports all of this unchanged, no caller had to move along.

/** Text formats that go into the analysis as plain text. */
export const TEXT_EXTENSIONS = [
  // Doku, Daten, Konfiguration
  ".md",
  ".txt",
  ".json",
  ".csv",
  ".yaml",
  ".yml",
  ".toml",
  ".xml",
  ".ini",
  // Code
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".css",
  ".scss",
  ".html",
  ".svg",
  ".sql",
  ".prisma",
  ".graphql",
  ".py",
  ".go",
  ".rb",
  ".rs",
  ".php",
  ".java",
  ".kt",
  ".swift",
  ".vue",
  ".svelte",
  ".astro",
] as const;

/**
 * Image formats. They go as an image to a sighted model (analyzeComplete in llm.ts), not as text: a screenshot is the only source
 * from which a design direction can be read that stands in no configuration file.
 *
 * No .gif: animated it is useless for a single-frame analysis, static every other format here does it better. No
 * .fig/.sketch/.xd: those are proprietary containers from which nothing can be taken without the respective vendor's renderer;
 * the usual way is the PNG export from them anyway.
 */
export const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp"] as const;

/**
 * Lockfiles. A class of their own because they are the only ones that regularly lie far above the text limit (a pnpm-lock.yaml of
 * a mid-sized Next.js project quickly reaches several hundred KB) and still carry real signal: which package manager, and which
 * versions are actually installed instead of the ranges from package.json.
 *
 * By file name instead of extension because the extension says nothing here: package-lock.json is .json, pnpm-lock.yaml is .yaml.
 * bun.lockb is missing on purpose: binary, and the text mode would only put garbage into the analysis.
 */
const LOCKFILE_NAMES = [
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "cargo.lock",
  "composer.lock",
  "gemfile.lock",
  "poetry.lock",
  "pubspec.lock",
] as const;

export const ALLOWED_FILE_EXTENSIONS = [
  ...TEXT_EXTENSIONS,
  ...IMAGE_EXTENSIONS,
  ".lock",
] as const;

export type ProjectFileKind = "text" | "lockfile" | "image";

export function extensionOf(filename: string): string {
  const lower = filename.toLowerCase();
  const dot = lower.lastIndexOf(".");
  return dot === -1 ? "" : lower.slice(dot);
}

/**
 * Which kind of file is this, or `null` if it isn't allowed at all.
 *
 * The lockfile test runs BEFORE the extension test because the two overlap (package-lock.json is also .json). Otherwise an 800 KB
 * lockfile would get the 200 KB text limit and be rejected, although it is expressly meant to be allowed.
 */
export function fileKind(filename: string): ProjectFileKind | null {
  const lower = filename.toLowerCase();
  const base = lower.split(/[\\/]/).pop() ?? lower;
  if (LOCKFILE_NAMES.includes(base as (typeof LOCKFILE_NAMES)[number])) return "lockfile";

  const ext = extensionOf(base);
  if (ext === ".lock") return "lockfile";
  if ((IMAGE_EXTENSIONS as readonly string[]).includes(ext)) return "image";
  if ((TEXT_EXTENSIONS as readonly string[]).includes(ext)) return "text";
  return null;
}

export function hasAllowedExtension(filename: string): boolean {
  return fileKind(filename) !== null;
}
