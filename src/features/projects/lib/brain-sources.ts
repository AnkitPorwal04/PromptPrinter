import "server-only";

import {
  ANALYSIS_TEXT_PER_FILE_BUDGET,
  ANALYSIS_TEXT_TOTAL_BUDGET,
  FILE_NAME_CAP,
  MAX_ANALYSIS_IMAGES,
} from "@/features/projects/lib/context-budgets";
import { truncate } from "@/shared/lib/chat-limits";
import { fileKind } from "@/features/projects/lib/project-files";
import { fetchRepoSnapshot, parseGithubRepoUrl, type RepoSnapshot } from "@/server/brain/github";
import type { BrainAnalysisInput } from "@/server/brain/analyze";
import { sourceDigest, type BrainSource } from "@/shared/lib/project-brain";
import type { createClient } from "@/server/supabase/server";
import { orThrow } from "@/server/supabase/query";
import { cutText } from "@/shared/lib/storable-text";

// Collects everything the project memory can be derived from: the uploaded project files and, if stored, the current state of the
// GitHub repo.
//
// WHY THIS LIVES HERE AND NOT IN server/brain/: the module knows the project files (features/projects) AND the GitHub import
// (server/brain). The layer rule allows features → server, not the other way round (see tests/guards/layer-boundaries.test.ts), so
// this is the only place where both may meet. server/brain/analyze.ts therefore gets finished data handed over and knows nothing
// of Supabase.

/** The request's image data may not exceed this total volume. */
const MAX_ANALYSIS_IMAGE_BYTES = 6 * 1024 * 1024;

type SupabaseClient = NonNullable<Awaited<ReturnType<typeof createClient>>>;

export type CollectedSources = {
  /** What goes to the model. */
  input: BrainAnalysisInput;
  /** What is stored and shown in the rail. */
  sources: BrainSource[];
  /** Fingerprint of the same sources, for "has anything changed since?". */
  digest: string;
  /** Analysed repo state (branch), if a repo was included. */
  repoRef: string | null;
  /** Canonical repo URL, if a valid one was given. */
  repoUrl: string | null;
};

/**
 * The fingerprint of the current source situation, without downloading anything.
 *
 * Separate from collectBrainSources() because the reading side (workspace layout, on EVERY page view) only needs to know whether
 * something changed. Starting a complete storage and GitHub pass for that would be absurd. File ID and size suffice: storage_path
 * is immutable, a changed file is always a new row (see project-file-cache.ts).
 */
export function digestOfSources(
  files: { id: string; sizeBytes: number }[],
  repoUrl: string | null
): string {
  const parts = files.map((f) => `file:${f.id}:${f.sizeBytes}`);
  if (repoUrl) parts.push(`repo:${repoUrl}`);
  return sourceDigest(parts);
}

/**
 * Loads files and repo and shapes the analysis input from them.
 *
 * A failed repo import throws (GithubImportError): it is an explicit statement by the user, and quietly carrying on without the
 * repo would deliver a result someone takes for "the repo was analysed". A single unreadable file is skipped instead: it wasn't
 * explicitly the subject of the request.
 */
export async function collectBrainSources(
  supabase: SupabaseClient,
  userId: string,
  projectId: string,
  options: { projectName: string; repoUrl: string | null; signal?: AbortSignal }
): Promise<CollectedSources> {
  // Explizites user_id neben RLS (CLAUDE.mds Defense-in-depth-Standard).
  const { data: rows } = orThrow(
    await supabase
    .from("project_files")
    .select("id, name, storage_path, size_bytes")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .order("created_at", { ascending: true }),
    "project_files"
  );

  const files = rows ?? [];

  const ref = options.repoUrl ? parseGithubRepoUrl(options.repoUrl) : null;

  // Repo and files in parallel: neither depends on the other, and both lie on the critical path of an analysis the user visibly waits for.
  const [snapshot, texts, images] = await Promise.all([
    ref ? fetchRepoSnapshot(ref, options.signal) : Promise.resolve(null),
    downloadTextFiles(supabase, files),
    downloadImageFiles(supabase, files),
  ]);

  const sources: BrainSource[] = [];
  const documents: BrainAnalysisInput["documents"] = [];

  // Repo first: it is the most reliable source (real manifests instead of what someone thought worth mentioning) and therefore gets
  // the first access to the text budget.
  if (snapshot) {
    sources.push({ kind: "repo", name: `${snapshot.ref.owner}/${snapshot.ref.repo}`, ref: snapshot.sha });
    documents.push(...repoDocuments(snapshot));
  }

  for (const file of texts) {
    // The browser writes the row: the name goes to the model and into the stored sources, so it is capped.
    const name = truncate(file.name, FILE_NAME_CAP);
    sources.push({ kind: "file", name });
    documents.push({ label: name, text: file.text });
  }

  const usedImages = images.slice(0, MAX_ANALYSIS_IMAGES).map((i) => ({ ...i, name: truncate(i.name, FILE_NAME_CAP) }));
  for (const image of usedImages) {
    sources.push({ kind: "image", name: image.name });
  }
  // The images not analysed are deliberately NOT listed in `sources`: otherwise the rail would claim a screenshot flowed in that
  // didn't. They stay in the project and are visible through the file list.

  const budgeted = applyTextBudget(documents);

  return {
    input: {
      projectName: options.projectName,
      documents: budgeted,
      images: usedImages.map((i) => ({ name: i.name, mediaType: i.mediaType, base64: i.base64 })),
      repo: snapshot
        ? {
            slug: `${snapshot.ref.owner}/${snapshot.ref.repo}`,
            description: snapshot.description,
            primaryLanguage: snapshot.primaryLanguage,
            topics: snapshot.topics,
            treeSummary: snapshot.treeSummary,
            fileCount: snapshot.fileCount,
          }
        : null,
    },
    sources,
    digest: digestOfSources(
      files.map((f) => ({ id: f.id, sizeBytes: f.size_bytes })),
      ref?.url ?? null
    ),
    repoRef: snapshot?.sha ?? null,
    repoUrl: ref?.url ?? null,
  };
}

/** The repo files as documents, with the repo path as label. */
function repoDocuments(snapshot: RepoSnapshot): BrainAnalysisInput["documents"] {
  return snapshot.files.map((file) => ({
    label: `${snapshot.ref.repo}/${file.path}`,
    text: file.content,
  }));
}

/**
 * Distributes the shared text budget in order.
 *
 * Sequentially and not proportionally, because the order is already the priority (repo manifests before uploaded notes). What no
 * longer fits is left out instead of cut proportionally: a package.json transferred a quarter of the way is worse than none, because
 * the model then fills in the rest instead of leaving it open.
 */
function applyTextBudget(documents: BrainAnalysisInput["documents"]): BrainAnalysisInput["documents"] {
  const out: BrainAnalysisInput["documents"] = [];
  let remaining = ANALYSIS_TEXT_TOTAL_BUDGET;

  for (const doc of documents) {
    if (remaining <= 0) break;
    const cap = Math.min(ANALYSIS_TEXT_PER_FILE_BUDGET, remaining);
    const text = doc.text.length > cap ? `${cutText(doc.text, cap - 1)}…` : doc.text;
    if (!text.trim()) continue;
    out.push({ label: doc.label, text });
    remaining -= text.length;
  }

  return out;
}

async function downloadTextFiles(
  supabase: SupabaseClient,
  files: { name: string; storage_path: string }[]
): Promise<{ name: string; text: string }[]> {
  const textFiles = files.filter((f) => fileKind(f.name) !== "image" && fileKind(f.name) !== null);

  const results = await Promise.all(
    textFiles.map(async (file) => {
      try {
        const { data: blob, error } = await supabase.storage
          .from("project-files")
          .download(file.storage_path);
        if (error || !blob) return null;
        return { name: file.name, text: (await blob.text()).trim() };
      } catch {
        return null;
      }
    })
  );

  return results.filter((r): r is { name: string; text: string } => r !== null && r.text.length > 0);
}

const IMAGE_MEDIA_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

function mediaTypeOf(name: string): string {
  const lower = name.toLowerCase();
  const dot = lower.lastIndexOf(".");
  return (dot === -1 ? undefined : IMAGE_MEDIA_TYPES[lower.slice(dot)]) ?? "image/png";
}

async function downloadImageFiles(
  supabase: SupabaseClient,
  files: { name: string; storage_path: string; size_bytes: number }[]
): Promise<{ name: string; mediaType: string; base64: string }[]> {
  const candidates = files.filter((f) => fileKind(f.name) === "image").slice(0, MAX_ANALYSIS_IMAGES);
  if (candidates.length === 0) return [];

  const results = await Promise.all(
    candidates.map(async (file) => {
      try {
        const { data: blob, error } = await supabase.storage
          .from("project-files")
          .download(file.storage_path);
        if (error || !blob) return null;
        const buffer = Buffer.from(await blob.arrayBuffer());
        return { name: file.name, mediaType: mediaTypeOf(file.name), base64: buffer.toString("base64"), bytes: buffer.byteLength };
      } catch {
        return null;
      }
    })
  );

  // Limit the volume only after loading: `size_bytes` is a value written by the client, the actual byte count is the reliable one.
  const out: { name: string; mediaType: string; base64: string }[] = [];
  let remaining = MAX_ANALYSIS_IMAGE_BYTES;
  for (const result of results) {
    if (!result || result.bytes > remaining) continue;
    remaining -= result.bytes;
    out.push({ name: result.name, mediaType: result.mediaType, base64: result.base64 });
  }
  return out;
}
