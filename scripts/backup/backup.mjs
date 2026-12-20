/**
 * Schreibt eine verschlüsselte Sicherung von Datenbank und Storage-Dateien. Liest nur, ändert nichts.
 *
 * Umgebung:
 *   BACKUP_DATABASE_URL          Session-Pooler oder direkte Verbindung (Port 5432)
 *   BACKUP_DATABASE_PASSWORD     falls nicht in der Adresse
 *   BACKUP_SUPABASE_URL          https://<ref>.supabase.co
 *   BACKUP_SUPABASE_SECRET_KEY   geheimer Schlüssel (service role)
 *   BACKUP_PUBLIC_KEY            öffentlicher Schlüssel als PEM (keygen.mjs)
 *   BACKUP_OUT                   Zielordner, Standard backup-out
 *   BACKUP_PG_IMAGE              Container für pg_dump und psql, "none" = vom Rechner
 *
 * Exit: 0 fertig · 1 keine Sicherung · 2 Sicherung geschrieben, aber eine Datei aus der Datenbank fehlt im Storage.
 * Ausgegeben werden nur Zahlen, keine Namen und keine Inhalte.
 */

import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  DATA_TABLES,
  DEFAULT_PG_IMAGE,
  SKIPPED_TABLES,
  copyRowCounts,
  encodeObjectPath,
  encryptFile,
  pgCommand,
  pgEnv,
  requireEnv,
  run,
  sha256,
  storageFetch,
} from "./lib.mjs";

const OBJECT_LIST = `select coalesce(json_agg(json_build_object(
  'bucket', bucket_id, 'name', name, 'metadata', metadata) order by bucket_id, name), '[]')
  from storage.objects`;

export function dumpArgs() {
  return [
    "--data-only",
    "--no-owner",
    "--no-privileges",
    ...DATA_TABLES.flatMap((table) => ["-t", table]),
    ...SKIPPED_TABLES.flatMap((table) => ["-T", table]),
  ];
}

/** Lädt die Objekte nach `folder`, je unter einer Nummer: ihre Namen sind keine sicheren Dateinamen. */
export async function downloadObjects(objects, folder, { url, key }, options) {
  const files = [];
  const missing = [];
  for (const [index, object] of objects.entries()) {
    const path = `${object.bucket}/${encodeObjectPath(object.name)}`;
    const response = await storageFetch(url, key, path, {}, options);
    // Die Schnittstelle meldet ein fehlendes Objekt als 404 oder als 400 mit "not_found" im Rumpf.
    if (response.status === 404 || (response.status === 400 && /not_?found/i.test(await response.clone().text()))) {
      missing.push({ bucket: object.bucket, name: object.name });
      continue;
    }
    if (!response.ok) throw new Error(`Downloading a file failed with status ${response.status}.`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const expected = Number(object.metadata?.size);
    if (Number.isFinite(expected) && bytes.length !== expected) {
      throw new Error(`A downloaded file has ${bytes.length} bytes, the database says ${expected}.`);
    }
    const file = `files/${index}`;
    await writeFile(join(folder, file), bytes);
    files.push({
      file,
      bucket: object.bucket,
      name: object.name,
      contentType: object.metadata?.mimetype ?? "application/octet-stream",
      cacheControl: object.metadata?.cacheControl ?? "max-age=3600",
      size: bytes.length,
      sha256: sha256(bytes),
    });
  }
  return { files, missing };
}

export async function backup(env = process.env, log = console.log) {
  const database = pgEnv(requireEnv(env, "BACKUP_DATABASE_URL"), env.BACKUP_DATABASE_PASSWORD);
  const storage = { url: requireEnv(env, "BACKUP_SUPABASE_URL"), key: requireEnv(env, "BACKUP_SUPABASE_SECRET_KEY") };
  const publicKey = requireEnv(env, "BACKUP_PUBLIC_KEY");
  const image = env.BACKUP_PG_IMAGE || DEFAULT_PG_IMAGE;
  const out = resolve(env.BACKUP_OUT || "backup-out");
  const createdAt = new Date().toISOString();

  // Der Klartext liegt nur in diesem Ordner und verschwindet mit ihm, auch bei einem Fehler.
  const work = await mkdtemp(join(tmpdir(), "pp-backup-"));
  try {
    const content = join(work, "content");
    await mkdir(join(content, "files"), { recursive: true });

    const data = join(content, "data.sql");
    await run(pgCommand("pg_dump", dumpArgs(), database, image), { outputFile: data });
    // Nur zum Nachsehen: wiederhergestellt wird das Schema aus supabase/migrations/.
    await run(pgCommand("pg_dump", ["--schema-only"], database, image), { outputFile: join(content, "schema.sql") });

    const rows = await copyRowCounts(data);
    if (!rows["auth.users"]) throw new Error("The dump holds no accounts. Wrong database? No backup written.");

    const listed = await run(pgCommand("psql", ["-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", OBJECT_LIST], database, image));
    const { files, missing } = await downloadObjects(JSON.parse(listed), content, storage);

    const manifest = { format: 1, createdAt, rows, files, missing };
    await writeFile(join(content, "manifest.json"), JSON.stringify(manifest, null, 2));

    // Nur relative Namen: tar liest "C:\..." sonst als fernen Rechner.
    await run({ command: "tar", args: ["-czf", "../content.tar.gz", "."], env: {} }, { cwd: content });
    await mkdir(out, { recursive: true });
    const target = join(out, `promptprinter-${createdAt.replace(/[:.]/g, "-")}.ppbak`);
    await encryptFile(join(work, "content.tar.gz"), target, publicKey);

    const total = Object.values(rows).reduce((sum, count) => sum + count, 0);
    log(`Accounts: ${rows["auth.users"]}. Rows: ${total} in ${Object.keys(rows).length} tables. Files: ${files.length}.`);
    log(`Encrypted backup: ${(await stat(target)).size} bytes.`);
    if (missing.length > 0) log(`Missing in storage although the database lists them: ${missing.length}.`);
    return { target, manifest };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    const { manifest } = await backup();
    process.exitCode = manifest.missing.length > 0 ? 2 : 0;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
