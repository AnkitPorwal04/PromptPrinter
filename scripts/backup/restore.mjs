/**
 * Spielt eine Sicherung in ein LEERES Supabase-Projekt ein, das die Migrationen aus supabase/migrations/ schon
 * trägt. Ein Ziel mit Daten lehnt es ab, so trifft ein Vertipper nie die laufende Datenbank.
 *
 * Aufruf:
 *   node scripts/backup/restore.mjs <datei.ppbak> --key <privat.pem> --local      in den lokalen Stack
 *   node scripts/backup/restore.mjs <datei.ppbak> --key <privat.pem>              Ziel aus der Umgebung
 *   node scripts/backup/restore.mjs <datei.ppbak> --key <privat.pem> --extract <ordner>   nur auspacken
 *
 * Ziel aus der Umgebung: RESTORE_DATABASE_URL, RESTORE_DATABASE_PASSWORD, RESTORE_SUPABASE_URL,
 * RESTORE_SUPABASE_SECRET_KEY. Ein Passwort des privaten Schlüssels: RESTORE_KEY_PASSPHRASE. Ohne installierte
 * Supabase-CLI: RESTORE_SUPABASE_CLI="npx --yes supabase@<version>".
 */

import { execSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  DEFAULT_PG_IMAGE,
  decryptFile,
  encodeObjectPath,
  pgCommand,
  pgEnv,
  requireEnv,
  run,
  sha256,
  storageFetch,
} from "./lib.mjs";

const TABLE_NAME = /^(public|auth)\.[a-z0-9_]+$/;

/** Die Tabellen, in denen im Ziel schon etwas steht. */
export function occupiedTables(counts) {
  return Object.keys(counts).filter((table) => counts[table] > 0);
}

/** Die Tabellen, deren Zahl nach dem Einspielen nicht zur Sicherung passt. */
export function countMismatches(expected, actual) {
  return Object.keys(expected).filter((table) => expected[table] !== actual[table]);
}

/** Das Inhaltsverzeichnis, geprüft: seine Namen landen in SQL und in Dateipfaden. */
export function checkManifest(manifest) {
  if (manifest.format !== 1) throw new Error("Unknown backup format.");
  for (const table of Object.keys(manifest.rows)) {
    if (!TABLE_NAME.test(table)) throw new Error("The manifest names an unexpected table.");
  }
  for (const entry of manifest.files) {
    if (!/^files\/\d+$/.test(entry.file) || !/^[a-z0-9-]+$/.test(entry.bucket)) {
      throw new Error("The manifest names an unexpected file.");
    }
  }
  return manifest;
}

async function unpack(archive, keyFile, folder, passphrase) {
  const temporary = await mkdtemp(join(tmpdir(), "pp-restore-"));
  try {
    await decryptFile(resolve(archive), join(temporary, "content.tar.gz"), await readFile(keyFile, "utf8"), passphrase);
    await mkdir(folder, { recursive: true });
    if ((await readdir(folder)).length > 0) throw new Error(`The folder ${folder} is not empty.`);
    await mkdir(join(temporary, "content"));
    await run({ command: "tar", args: ["-xzf", "../content.tar.gz"], env: {} }, { cwd: join(temporary, "content") });
    await cp(join(temporary, "content"), folder, { recursive: true });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

function localTarget(env) {
  const cli = env.RESTORE_SUPABASE_CLI || "supabase";
  const output = execSync(`${cli} status -o env`, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const status = Object.fromEntries([...output.matchAll(/^([A-Z0-9_]+)="?([^"\r\n]*)"?/gm)].map((m) => [m[1], m[2]]));
  if (!status.DB_URL || !status.API_URL || !status.SERVICE_ROLE_KEY) throw new Error("The local stack is not running.");
  return { database: pgEnv(status.DB_URL), url: status.API_URL, key: status.SERVICE_ROLE_KEY };
}

function environmentTarget(env) {
  return {
    database: pgEnv(requireEnv(env, "RESTORE_DATABASE_URL"), env.RESTORE_DATABASE_PASSWORD),
    url: requireEnv(env, "RESTORE_SUPABASE_URL"),
    key: requireEnv(env, "RESTORE_SUPABASE_SECRET_KEY"),
  };
}

async function tableCounts(tables, database, image) {
  const query = tables.map((table) => `select '${table}', count(*) from ${table}`).join(" union all ");
  const output = await run(pgCommand("psql", ["-X", "-At", "-F", " ", "-v", "ON_ERROR_STOP=1", "-c", query], database, image));
  return Object.fromEntries(
    output
      .trim()
      .split(/\r?\n/)
      .map((line) => line.split(" "))
      .map(([table, count]) => [table, Number(count)])
  );
}

async function uploadFiles(files, folder, { url, key }) {
  for (const entry of files) {
    const bytes = await readFile(join(folder, entry.file));
    if (sha256(bytes) !== entry.sha256) throw new Error("A file in the backup does not match its checksum.");
    const path = `${entry.bucket}/${encodeObjectPath(entry.name)}`;
    const uploaded = await storageFetch(url, key, path, {
      method: "POST",
      headers: { "content-type": entry.contentType, "cache-control": entry.cacheControl, "x-upsert": "true" },
      body: bytes,
    });
    if (!uploaded.ok) throw new Error(`Uploading a file failed with status ${uploaded.status}.`);
    const stored = await storageFetch(url, key, path);
    if (!stored.ok || sha256(Buffer.from(await stored.arrayBuffer())) !== entry.sha256) {
      throw new Error("A restored file differs from the backup.");
    }
  }
}

export async function restoreInto(folder, target, image, log = console.log) {
  const manifest = checkManifest(JSON.parse(await readFile(join(folder, "manifest.json"), "utf8")));
  const tables = Object.keys(manifest.rows);

  const occupied = occupiedTables(await tableCounts(tables, target.database, image));
  if (occupied.length > 0) {
    throw new Error(`The target is not empty (${occupied.join(", ")}). Restore only into a freshly migrated project.`);
  }

  // Trigger aus, sonst legt die Anmeldung die Profile ein zweites Mal an; alles oder nichts in einer Transaktion.
  const sql = async function* () {
    yield "SET session_replication_role = replica;\n";
    yield* createReadStream(join(folder, "data.sql"));
  };
  await run(pgCommand("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "--single-transaction", "-f", "-"], target.database, image), {
    input: sql(),
  });

  const wrong = countMismatches(manifest.rows, await tableCounts(tables, target.database, image));
  if (wrong.length > 0) throw new Error(`Row counts differ from the backup in: ${wrong.join(", ")}.`);

  await uploadFiles(manifest.files, folder, target);

  const total = Object.values(manifest.rows).reduce((sum, count) => sum + count, 0);
  log(`Restored and checked: ${total} rows in ${tables.length} tables, ${manifest.files.length} files.`);
  log(`Backup taken: ${manifest.createdAt}.`);
  if (manifest.missing.length > 0) log(`Files already missing when it was taken: ${manifest.missing.length}.`);
  return manifest;
}

export async function restore(argv, env = process.env, log = console.log) {
  const [archive, ...rest] = argv;
  const option = (name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
  const keyFile = option("--key");
  if (!archive || archive.startsWith("--") || !keyFile) {
    throw new Error("Usage: node scripts/backup/restore.mjs <file.ppbak> --key <private.pem> [--local | --extract <folder>]");
  }

  const extractTo = option("--extract");
  if (extractTo) {
    await unpack(archive, keyFile, resolve(extractTo), env.RESTORE_KEY_PASSPHRASE);
    log(`Unpacked to ${resolve(extractTo)}. This is readable personal data: delete the folder when you are done.`);
    return;
  }

  const target = rest.includes("--local") ? localTarget(env) : environmentTarget(env);
  const temporary = await mkdtemp(join(tmpdir(), "pp-restore-"));
  try {
    const folder = join(temporary, "content");
    await unpack(archive, keyFile, folder, env.RESTORE_KEY_PASSPHRASE);
    await restoreInto(folder, target, env.BACKUP_PG_IMAGE || DEFAULT_PG_IMAGE, log);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await restore(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
