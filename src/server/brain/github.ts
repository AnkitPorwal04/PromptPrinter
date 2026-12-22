import "server-only";
import { cutText } from "@/shared/lib/storable-text";

import { optionalEnv } from "@/server/env-value";
import { readCappedText } from "@/server/llm/http";
import { logEvent, logWarning } from "@/shared/lib/observability";
import { selectSignalFiles, summarizeTree } from "@/server/brain/github-select";

// GitHub import for the project memory.
//
// ─── Why there is no SSRF risk here ────────────────────────────────────────
// The user gives a repo URL and the server then fetches data. That is exactly the shape in which the app once had a real
// SSRF hole (BYOK custom provider: `z.string().url()`, and the server fetched whatever was there). So the approach here is
// different:
//
//   The entered URL is NEVER fetched. Only `owner` and `repo` are extracted from it, both validated against GitHub's own
//   name alphabet, and afterwards only URLs are called that this module assembles itself from two hard-wired hosts.
//
// So no input value can determine the target of the request: no `169.254.169.254`, no `localhost`, no redirect trick.
// assertPublicHttpsUrl() (url-safety.ts) is consequently NOT needed here: that function exists for a host that comes from
// user input, and that is ruled out by construction.
//
// ─── Why two hosts ─────────────────────────────────────────────────────────
// api.github.com is capped at 60 requests/hour PER IP when unauthenticated; on a shared server IP that is used up after a
// few analyses. So only the two requests that must go through it do (metadata + file tree), and the actual file contents
// come from raw.githubusercontent.com, which does not count against this quota. "14 requests per analysis" becomes 2. With
// GITHUB_TOKEN set it is 5000/h, and then it is no issue anyway.

const API_HOST = "https://api.github.com";
const RAW_HOST = "https://raw.githubusercontent.com";

/**
 * GitHub's own name alphabet.
 *
 * User and organisation names on GitHub may only contain letters, digits and hyphens, in particular NO dots. That is not
 * cosmetic here but the check that tells the short form `owner/repo` from a foreign host like `evil.com/owner/repo`: the
 * latter fails on the dot in the owner segment.
 *
 * Repo names may additionally contain dots and underscores.
 */
const OWNER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const REPO_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export type GithubRepoRef = {
  owner: string;
  repo: string;
  /** Canonically reassembled, never the raw input. */
  url: string;
};

/** Why an import failed, as a stable code, never as provider text. The UI translates it itself. */
export type GithubErrorCode =
  | "repo_invalid_url"
  | "repo_not_found"
  | "repo_rate_limited"
  | "repo_unavailable"
  | "repo_empty";

export class GithubImportError extends Error {
  constructor(readonly code: GithubErrorCode, message?: string) {
    super(message ?? code);
    this.name = "GithubImportError";
  }
}

/**
 * Pulls owner/repo out of whatever a person writes down as "my repo".
 *
 * Accepts the web URL (also with /tree/main/... behind it), the .git form, the SSH form and the bare `owner/repo` short
 * form. Returns `null` as soon as anything does not fit; there is deliberately no "oh well, let's try" path, because this
 * function's result decides which URL the server calls next.
 */
export function parseGithubRepoUrl(raw: string): GithubRepoRef | null {
  const input = raw.trim();
  if (!input || input.length > 300) return null;

  // Strip scheme + host, but ONLY if the host really is github.com. If a scheme remains afterwards, it was another host
  // (`https://evil.com/owner/repo`): reject instead of guessing.
  const ssh = input.match(/^git@github\.com:(.+)$/i);
  let path = ssh ? ssh[1] : input.replace(/^(https?:\/\/)?(www\.)?github\.com\//i, "");
  if (/^[a-z][a-z0-9+.-]*:/i.test(path)) return null;

  // Strip query and fragment before splitting: GitHub's own UI regularly appends `?tab=readme-ov-file` or `#readme`, and
  // whoever copies the address bar brings that along. It adds nothing for owner/repo.
  path = path.split("#")[0].split("?")[0];
  path = path.replace(/^\/+/, "").replace(/\.git$/i, "");

  const segments = path.split("/").filter((s) => s.length > 0);
  if (segments.length < 2) return null;

  // Everything behind owner/repo (e.g. /tree/main/src) is discarded, not interpreted: the whole repo on its default branch
  // is always analysed.
  const [owner, repo] = segments;
  if (!OWNER_PATTERN.test(owner) || !REPO_PATTERN.test(repo)) return null;

  return { owner, repo, url: `https://github.com/${owner}/${repo}` };
}

// The file selection lives in github-select.ts (file size) and stays reachable from here.
export { selectSignalFiles, summarizeTree };

export type RepoFile = { path: string; content: string };

export type RepoSnapshot = {
  ref: GithubRepoRef;
  /** Analysierter Stand (Default-Branch). */
  sha: string;
  defaultBranch: string;
  description: string | null;
  /** GitHub's own language detection, a good first hint. */
  primaryLanguage: string | null;
  topics: string[];
  /** Verdichteter Verzeichnisbaum, siehe summarizeTree(). */
  treeSummary: string;
  /** Number of files in the repo (before any trimming), for the condensing. */
  fileCount: number;
  files: RepoFile[];
};

/** And take at most this much text per file. */
const MAX_REPO_FILE_CHARS = 20000;

/**
 * The import does not read larger files: the foreign repo decides how big they are, and up to 14 run in parallel. The limit
 * applies to the size from GitHub's tree, before the selection hands out its slots, and while reading.
 */
const MAX_REPO_FILE_BYTES = 200_000;

/** Directories whose content says nothing about the architecture. */
const IGNORED_TREE_PREFIXES = [
  "node_modules/",
  ".git/",
  ".next/",
  "dist/",
  "build/",
  "vendor/",
  "target/",
  "coverage/",
  ".venv/",
  "__pycache__/",
  ".turbo/",
];

const REQUEST_TIMEOUT_MS = 15000;

/**
 * Combines the abort passed in by the caller (the analysis route passes its own request.signal) WITH the fixed timeout
 * instead of REPLACING it.
 *
 * `signal ?? AbortSignal.timeout(...)` looked like a fallback but was a replacement: the only production caller always
 * passes a signal, so the `??` branch never applied and the 15 s did not exist. If GitHub hung, the analysis ran up to the
 * route's maxDuration (300 s) instead of aborting after 15 seconds. Same pattern as llm.ts' withProviderTimeout.
 */
export function withRequestTimeout(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function githubHeaders(): HeadersInit {
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": "PromptPrinter-ProjectBrain",
    "x-github-api-version": "2022-11-28",
  };
  // Optional: raises the quota from 60/h to 5000/h. Everything works without a token, just less often (see the header comment).
  // optionalEnv: an empty token or a line break behind it (picked up when pasting into Vercel) turned every import into a
  // "repo_unavailable".
  const token = optionalEnv("GITHUB_TOKEN");
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  return headers;
}

/**
 * Logs how much of the GitHub quota is left. Without this line it could not be seen whether GITHUB_TOKEN really takes
 * effect in production: the header only appears in GitHub's response, and the route does not pass it on. With a token this
 * shows `limit: 5000`, without `limit: 60` (per IP, quickly used up on a shared server IP).
 *
 * Never the token itself, only whether one is set. A response without these headers (the raw files from the CDN) logs nothing.
 */
function logQuota(res: Response): void {
  // Number(null) is 0: check for presence first, otherwise every response without the headers would report "limit 0".
  const rawLimit = res.headers.get("x-ratelimit-limit");
  const rawRemaining = res.headers.get("x-ratelimit-remaining");
  if (rawLimit === null || rawRemaining === null) return;
  const limit = Number(rawLimit);
  const remaining = Number(rawRemaining);
  if (!Number.isFinite(limit) || !Number.isFinite(remaining)) return;
  logEvent("brain.github_quota", {
    authenticated: Boolean(optionalEnv("GITHUB_TOKEN")),
    limit,
    remaining,
  });
}

async function githubJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: githubHeaders(),
      signal: withRequestTimeout(signal),
      // A redirect could leave the target; there is no legitimate reason for it here, so do not follow at all (same line as
      // llm.ts' customComplete).
      redirect: "error",
    });
  } catch {
    throw new GithubImportError("repo_unavailable");
  }

  logQuota(res);

  if (res.status === 404) throw new GithubImportError("repo_not_found");
  if (res.status === 403 || res.status === 429) {
    // GitHub sets x-ratelimit-remaining: 0 when the quota is used up; a 403 without it is more likely "private repo, no
    // access", and from the user's view that is the same as "does not exist".
    const exhausted = res.headers.get("x-ratelimit-remaining") === "0";
    // For the user only "try again in an hour", for the operator an alarm: the quota is an operational state, not a user error.
    if (exhausted) {
      logWarning("brain.github_rate_limited", { authenticated: Boolean(optionalEnv("GITHUB_TOKEN")) });
    }
    throw new GithubImportError(exhausted ? "repo_rate_limited" : "repo_not_found");
  }
  if (!res.ok) throw new GithubImportError("repo_unavailable");

  try {
    return (await res.json()) as T;
  } catch {
    throw new GithubImportError("repo_unavailable");
  }
}

type RepoMeta = {
  private?: boolean;
  default_branch?: string;
  description?: string | null;
  language?: string | null;
  topics?: string[];
};

type TreeResponse = {
  // The SHA of the returned tree object itself. GitHub only accepts a branch name here as a convenience but resolves it
  // internally to the exact tree state. If even one file changes, this SHA changes.
  sha?: string;
  tree?: { path?: string; type?: string; size?: number }[];
  truncated?: boolean;
};

/**
 * Fetches the analysable state of a public repo.
 *
 * Private repos are deliberately not supported: that would need OAuth with repo scope, i.e. permanent access to foreign
 * source code on the server. That is a trust and privacy question of its own, not an extension of this feature; whoever
 * wants a private repo analysed uploads the relevant files, which is what the file list is for.
 */
export async function fetchRepoSnapshot(
  ref: GithubRepoRef,
  signal?: AbortSignal
): Promise<RepoSnapshot> {
  const slug = `${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;

  const meta = await githubJson<RepoMeta>(`${API_HOST}/repos/${slug}`, signal);
  // With GITHUB_TOKEN GitHub also answers for private repos the token can see. To the person such a repo counts as one that
  // does not exist, and it ends after the metadata.
  if (meta.private === true) throw new GithubImportError("repo_not_found");
  const defaultBranch = typeof meta.default_branch === "string" ? meta.default_branch : "main";

  const tree = await githubJson<TreeResponse>(
    `${API_HOST}/repos/${slug}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`,
    signal
  );

  const blobs = (tree.tree ?? [])
    .filter((entry) => entry.type === "blob" && typeof entry.path === "string")
    .filter((entry) => !IGNORED_TREE_PREFIXES.some((prefix) => (entry.path as string).startsWith(prefix)));
  const paths = blobs.map((entry) => entry.path as string);

  if (paths.length === 0) throw new GithubImportError("repo_empty");

  // A file that is too large counts in the tree and the count but does not enter the selection: its slot goes to the next
  // signal file. If the size is missing, the limit while reading decides (fetchRawFile).
  const readable = blobs
    .filter((entry) => !(typeof entry.size === "number" && entry.size > MAX_REPO_FILE_BYTES))
    .map((entry) => entry.path as string);

  // In parallel, since none of these files depends on another and they all live on the CDN. Serially, 14 files would add up
  // to 14 latencies on the critical path of an analysis the user visibly waits for.
  const files = (
    await Promise.all(
      selectSignalFiles(readable).map((path) => fetchRawFile(ref, defaultBranch, path, signal))
    )
  ).filter((file): file is RepoFile => file !== null);

  return {
    ref,
    // The tree SHA, not defaultBranch (a fixed string like "main", unchanging for EVERY repo on EVERY run). Migration 0037
    // gives the column the purpose of recognising a memory as stale once the repo changes, which a branch name instead of a
    // real content SHA could never do. tree.sha is the SHA of the returned tree object itself (see TreeResponse above), so it
    // changes with every change to the file set, and costs no extra request.
    sha: typeof tree.sha === "string" ? tree.sha : defaultBranch,
    defaultBranch,
    description: typeof meta.description === "string" ? meta.description : null,
    primaryLanguage: typeof meta.language === "string" ? meta.language : null,
    topics: Array.isArray(meta.topics)
      ? meta.topics.filter((t) => typeof t === "string").slice(0, 12)
      : [],
    treeSummary: summarizeTree(paths),
    fileCount: paths.length,
    files,
  };
}

/**
 * The tree SHA of the default branch right now, with ONE request (#244). The same number fetchRepoSnapshot stores as `sha`
 * when analysing: GitHub resolves "HEAD" to the default branch, and the root tree's SHA does not depend on whether the tree
 * is delivered recursively (checked against api.github.com). Without `recursive` the response stays small.
 */
export async function fetchRepoHeadSha(ref: GithubRepoRef, signal?: AbortSignal): Promise<string> {
  const slug = `${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
  const tree = await githubJson<TreeResponse>(`${API_HOST}/repos/${slug}/git/trees/HEAD`, signal);
  if (typeof tree.sha !== "string" || !GIT_SHA.test(tree.sha)) throw new GithubImportError("repo_unavailable");
  return tree.sha;
}

/** A full Git SHA. An older memory still carries the branch name instead of a SHA and cannot be compared. */
export const GIT_SHA = /^[0-9a-f]{40}$/;

/**
 * A single file from the raw CDN. A failure here is no reason to abort the whole analysis: one missing file of fourteen only
 * means one signal fewer. A file over MAX_REPO_FILE_BYTES counts like a missing one (the content can arrive larger than the
 * tree announced, e.g. if the branch has moved on meanwhile).
 */
async function fetchRawFile(
  ref: GithubRepoRef,
  branch: string,
  path: string,
  signal?: AbortSignal
): Promise<RepoFile | null> {
  // The path comes from GitHub's own tree response, not from user input. Still encoded segment by segment: a file name with
  // `?` or `#` would otherwise end the URL in the wrong place.
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  const url = `${RAW_HOST}/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/${encodeURIComponent(branch)}/${encodedPath}`;

  try {
    const res = await fetch(url, {
      signal: withRequestTimeout(signal),
      redirect: "error",
      headers: { "user-agent": "PromptPrinter-ProjectBrain" },
    });
    if (!res.ok) return null;
    const text = await readCappedText(res, MAX_REPO_FILE_BYTES);
    return {
      path,
      content: text.length > MAX_REPO_FILE_CHARS ? `${cutText(text, MAX_REPO_FILE_CHARS)}…` : text,
    };
  } catch {
    // Too large (readCappedText then aborts the rest) or the request failed: the file is missing.
    return null;
  }
}
