import "server-only";
import { cutText } from "@/shared/lib/storable-text";

// The pure selection for the GitHub import (split out of github.ts for file size): which files of a repo are fetched and
// how the tree is condensed. No network, no environment, no database: paths in, paths and text out.

/**
 * Files from which a stack can actually be read, in this order, because the budget is handed out top to bottom.
 *
 * First the manifests (they give language, framework and dependencies in one file), then build/tooling configuration
 * (conventions), then database schemas, last the README (prose, least reliable, but good for the project's purpose).
 */
const SIGNAL_FILES = [
  "package.json",
  "pyproject.toml",
  "requirements.txt",
  "go.mod",
  "Cargo.toml",
  "composer.json",
  "Gemfile",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "pubspec.yaml",
  "Package.swift",
  "tsconfig.json",
  "next.config.ts",
  "next.config.js",
  "next.config.mjs",
  "vite.config.ts",
  "nuxt.config.ts",
  "svelte.config.js",
  "astro.config.mjs",
  "angular.json",
  "tailwind.config.ts",
  "tailwind.config.js",
  "eslint.config.mjs",
  "eslint.config.js",
  ".eslintrc.json",
  "biome.json",
  "prisma/schema.prisma",
  "drizzle.config.ts",
  "supabase/config.toml",
  "docker-compose.yml",
  "Dockerfile",
  "README.md",
  "readme.md",
  "CONTRIBUTING.md",
  "CLAUDE.md",
  "AGENTS.md",
] as const;

/** Fetch at most this many files; each is its own request. */
const MAX_REPO_FILES = 14;

/**
 * Condenses the file tree into something that fits in a prompt.
 *
 * A repo quickly has thousands of paths; transferring them one by one would be expensive and unnecessary for the question
 * "how is the project built?". What matters is the shape: which directories exist in the first two levels, how many files
 * they hold and which extensions dominate. Architecture can be read from exactly that (`app/` + `components/` + `lib/`
 * says more than 900 single paths).
 */
export function summarizeTree(paths: string[], maxChars = 2000): string {
  const counts = new Map<string, number>();
  const extensions = new Map<string, number>();

  for (const path of paths) {
    const segments = path.split("/");
    const dir = segments.length === 1 ? "(root)" : segments.slice(0, 2).join("/");
    counts.set(dir, (counts.get(dir) ?? 0) + 1);

    const dot = segments[segments.length - 1].lastIndexOf(".");
    if (dot > 0) {
      const ext = segments[segments.length - 1].slice(dot).toLowerCase();
      extensions.set(ext, (extensions.get(ext) ?? 0) + 1);
    }
  }

  const dirs = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 40)
    .map(([dir, n]) => `${dir} (${n})`);

  const exts = [...extensions.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([ext, n]) => `${ext} ${n}`);

  const summary = `Verzeichnisse: ${dirs.join(", ")}\nDateitypen: ${exts.join(", ")}`;
  return summary.length > maxChars ? `${cutText(summary, maxChars - 1)}…` : summary;
}

/** Is this path one of the files from which the stack can be read? */
function signalRank(path: string): number {
  const index = SIGNAL_FILES.indexOf(path as (typeof SIGNAL_FILES)[number]);
  if (index !== -1) return index;
  // A manifest in a workspace subfolder counts too (monorepo), but worse than the one in the root.
  const base = path.split("/").pop() ?? "";
  const baseIndex = SIGNAL_FILES.indexOf(base as (typeof SIGNAL_FILES)[number]);
  return baseIndex === -1 ? -1 : baseIndex + SIGNAL_FILES.length;
}

/**
 * How many hits of the same file name are taken at most.
 *
 * On the first real run against this repo itself, 5 of the 14 slots went to `README.md` files deep under `.claude/skills`:
 * the name match above takes every hit, however deep. Five descriptions of the same UI kit say nothing about the stack that
 * the first did not, and they displaced files that would have. Two per name keep the monorepo case (one package.json per
 * workspace) intact and cut the repetition.
 */
const MAX_PER_BASENAME = 2;

/**
 * Picks the files that are actually fetched.
 *
 * Sorted by signal rank, ties by path depth: `package.json` in the root before `apps/web/package.json`, because the upper
 * one describes the project and the lower one a part of it.
 */
export function selectSignalFiles(paths: string[], limit = MAX_REPO_FILES): string[] {
  const ranked = paths
    .map((path) => ({ path, rank: signalRank(path), depth: path.split("/").length }))
    .filter((entry) => entry.rank !== -1)
    .sort((a, b) => a.rank - b.rank || a.depth - b.depth || a.path.localeCompare(b.path));

  const perBasename = new Map<string, number>();
  const chosen: string[] = [];

  for (const entry of ranked) {
    if (chosen.length >= limit) break;
    const base = (entry.path.split("/").pop() ?? "").toLowerCase();
    const used = perBasename.get(base) ?? 0;
    if (used >= MAX_PER_BASENAME) continue;
    perBasename.set(base, used + 1);
    chosen.push(entry.path);
  }

  return chosen;
}
