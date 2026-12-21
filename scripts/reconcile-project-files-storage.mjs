/**
 * Finds objects in a private storage bucket that no row points to any more, and removes them, only with --delete.
 * Two buckets, each against the table whose storage_path column names the living objects:
 *   --bucket=project-files     (default)  against project_files
 *   --bucket=chat-attachments               against message_attachments (migration 0045)
 * The paths are {userId}/{folder}/{file} in both, the folder is the project or the chat.
 * Where orphans come from: storage objects don't cascade with a row. Whoever deletes rows (a chat, a project, an account, messages
 * replaced on editing) removes the objects only afterwards and never lets that stop them; if this step fails, an object without a
 * row stays behind. It costs storage, nothing else: the bucket is private, reading goes through a row that no longer exists.
 * Only what is surely orphaned is deleted:
 *   - Bucket and table are read completely, page by page: list() returns 100 entries by default, PostgREST at most 1000 rows.
 *     Folders have the id null in list(); the script descends into each.
 *   - If the database counts other rows than were read, or a row after all points to one of the orphans right before deleting,
 *     a list was incomplete: abort, nothing deleted.
 *   - Objects younger than one hour are never deleted. On upload the object comes first, then the row.
 * Usage:
 *   node scripts/reconcile-project-files-storage.mjs                             # list only
 *   node scripts/reconcile-project-files-storage.mjs --delete                    # delete afterwards
 *   node scripts/reconcile-project-files-storage.mjs --bucket=chat-attachments   # the other bucket
 * Exit: 0 done · 1 error (wrong call, reading or deleting failed) · 2 aborted because a list might be incomplete; nothing deleted, start again later.
 * Needs the service-role access like server/supabase/admin.ts, read from .env.local, otherwise .env. If the values there point to
 * production, the script runs against production.
 * The rows are read by collectStoragePaths from shared/lib/storage-cleanup.ts, like deleting an account. Node 24 loads the
 * TypeScript file itself and reports MODULE_TYPELESS_PACKAGE_JSON once, a notice, not an error.
 */

import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chunkPaths, collectStoragePaths, removeAllPaths } from "../src/shared/lib/storage-cleanup.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Bucket → the table whose storage_path column names the living objects. */
export const BUCKETS = {
  "project-files": "project_files",
  "chat-attachments": "message_attachments",
};

/** So many entries one list() call fetches. By default storage returns 100 and doesn't say whether there are more. */
export const LIST_PAGE_SIZE = 100;

/** The script never deletes younger objects: their upload may still be running, the row comes only afterwards. */
export const MIN_AGE_MS = 60 * 60 * 1000;

/** So many paths the last check before deleting asks at once; they stand in the URL. */
export const RECHECK_BATCH = 20;

/** A list might be incomplete: the script aborts instead of working with it. */
export class IncompleteListError extends Error {}

/** An entry from list() is a folder if it has no id. When in doubt a folder: looking inside deletes nothing. */
function isFolder(entry) {
  return entry.id === null || entry.id === undefined;
}

/** An object's latest timestamp in milliseconds, null without a readable one (the object then counts as fresh). */
function lastChange(entry) {
  const times = [entry.created_at, entry.updated_at]
    .map((value) => (value ? Date.parse(value) : Number.NaN))
    .filter((time) => Number.isFinite(time));
  return times.length > 0 ? Math.max(...times) : null;
}

/** All entries of ONE folder, sorted by name and page by page, until a page is no longer full. */
async function listFolder(bucket, prefix) {
  const entries = [];
  for (let offset = 0; ; offset += LIST_PAGE_SIZE) {
    const { data, error } = await bucket.list(prefix, {
      limit: LIST_PAGE_SIZE,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) throw error;
    const page = data ?? [];
    entries.push(...page);
    if (page.length < LIST_PAGE_SIZE) return entries;
  }
}

/**
 * All objects of the bucket with the time of their last change. list() shows one folder level, the script descends into every
 * folder as deep as it goes: an object outside the usual shape doesn't stay invisible.
 * @param bucket `supabase.storage.from(name)`
 * @returns {Promise<{ path: string, changedAt: number | null }[]>}
 */
export async function listAllObjects(bucket) {
  const objects = [];
  const folders = [""];
  while (folders.length > 0) {
    const prefix = folders.pop();
    for (const entry of await listFolder(bucket, prefix)) {
      const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (isFolder(entry)) folders.push(path);
      else objects.push({ path, changedAt: lastChange(entry) });
    }
  }
  return objects;
}

/**
 * All storage_path values of the table, page by page and sorted by id. Afterwards the database counts itself: if its number
 * differs (a page boundary below 1000, rows that were added or vanished during the run), the function throws IncompleteListError
 * instead of returning a list by which a living file would look orphaned.
 */
export async function readKnownPaths(supabase, table) {
  const paths = await collectStoragePaths((from, to) =>
    supabase.from(table).select("storage_path").order("id").range(from, to)
  );
  const { count, error } = await supabase.from(table).select("id", { count: "exact", head: true });
  if (error) throw error;
  if (count !== paths.length) {
    throw new IncompleteListError(`${paths.length} Zeilen in ${table} gelesen, die Datenbank zählt ${count ?? "keine"}.`);
  }
  return new Set(paths);
}

/** The paths a row after all points to: the last check right before deleting, path by path in the table. */
async function stillReferenced(supabase, table, paths) {
  const found = [];
  for (const batch of chunkPaths(paths, RECHECK_BATCH)) {
    const { data, error } = await supabase.from(table).select("storage_path").in("storage_path", batch);
    if (error) throw error;
    found.push(...(data ?? []).map((row) => row.storage_path));
  }
  return found;
}

const describeObject = ({ path, changedAt }) =>
  `  - ${path} (${changedAt === null ? "ohne Zeitstempel" : `geändert ${new Date(changedAt).toISOString()}`})`;

const errorText = (err) => (err instanceof Error ? err.message : typeof err === "object" ? JSON.stringify(err) : String(err));

/**
 * The whole flow, without process.exit and with a client passed in, so a test can run it against a dummy. Returns the exit code (meaning in the header comment).
 * @param {{ supabase: any, bucket: string, shouldDelete?: boolean, now?: number,
 *           log?: (line: string) => void, logError?: (line: string) => void }} options
 */
export async function run(options) {
  const { supabase, bucket, shouldDelete = false, now = Date.now(), log = console.log, logError = console.error } = options;
  const table = BUCKETS[bucket];
  if (!table) {
    logError(`Unbekannter Bucket "${bucket}". Erlaubt: ${Object.keys(BUCKETS).join(", ")}.`);
    return 1;
  }

  let objects;
  let known;
  try {
    objects = await listAllObjects(supabase.storage.from(bucket));
    known = await readKnownPaths(supabase, table);
  } catch (err) {
    if (err instanceof IncompleteListError) {
      logError(`Abgebrochen, nichts gelöscht: ${err.message} Später erneut starten.`);
      return 2;
    }
    logError(`Lesen gescheitert, nichts gelöscht: ${errorText(err)}`);
    return 1;
  }

  const orphans = objects.filter((object) => !known.has(object.path));
  const old = orphans.filter((object) => object.changedAt !== null && now - object.changedAt >= MIN_AGE_MS);
  const fresh = orphans.filter((object) => !old.includes(object));

  log(`${objects.length} Objekte im Bucket "${bucket}", ${known.size} Zeilen in ${table}.`);
  if (orphans.length === 0) {
    log("Keine verwaisten Objekte gefunden.");
    return 0;
  }
  if (old.length > 0) {
    log(`${old.length} verwaiste(s) Objekt(e), älter als eine Stunde:`);
    for (const object of old) log(describeObject(object));
  }
  if (fresh.length > 0) {
    log(`${fresh.length} Objekt(e) ohne Zeile, aber jünger als eine Stunde oder ohne Zeitstempel (nie gelöscht):`);
    for (const object of fresh) log(describeObject(object));
  }

  if (!shouldDelete) {
    log("\nNur gelistet. --delete anhängen, um die älteren zu entfernen.");
    return 0;
  }
  if (old.length === 0) {
    log("\nNichts zu löschen.");
    return 0;
  }

  const paths = old.map((object) => object.path);
  let referenced;
  try {
    referenced = await stillReferenced(supabase, table, paths);
  } catch (err) {
    logError(`Letzte Prüfung gescheitert, nichts gelöscht: ${errorText(err)}`);
    return 1;
  }
  if (referenced.length > 0) {
    logError(
      `Abgebrochen, nichts gelöscht: auf ${referenced.length} der Waisen zeigt doch eine Zeile, eine Liste war unvollständig. Später erneut starten.`
    );
    return 2;
  }

  const { removed, failed } = await removeAllPaths((batch) => supabase.storage.from(bucket).remove(batch), paths);
  log(`\n${removed} Objekt(e) gelöscht.`);
  if (failed > 0) {
    logError(`${failed} Objekt(e) ließen sich nicht löschen, beim nächsten Lauf erneut.`);
    return 1;
  }
  return 0;
}

/** The values from .env.local, otherwise .env; null if neither names URL and service-role key. */
function loadEnv() {
  for (const file of [".env.local", ".env"]) {
    const path = join(ROOT, file);
    if (!existsSync(path)) continue;
    const vars = {};
    for (const line of readFileSync(path, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
      const eq = trimmed.indexOf("=");
      vars[trimmed.slice(0, eq).trim()] = trimmed
        .slice(eq + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
    }
    if (vars.NEXT_PUBLIC_SUPABASE_URL && vars.SUPABASE_SERVICE_ROLE_KEY) return vars;
  }
  return null;
}

async function main() {
  const bucket = process.argv.find((arg) => arg.startsWith("--bucket="))?.slice("--bucket=".length) ?? "project-files";
  if (!BUCKETS[bucket]) {
    console.error(`Unbekannter Bucket "${bucket}". Erlaubt: ${Object.keys(BUCKETS).join(", ")}.`);
    return 1;
  }
  const env = loadEnv();
  if (!env) {
    console.error("Keine .env.local/.env mit NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY gefunden.");
    return 1;
  }
  const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
  return run({ supabase, bucket, shouldDelete: process.argv.includes("--delete") });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main());
}
