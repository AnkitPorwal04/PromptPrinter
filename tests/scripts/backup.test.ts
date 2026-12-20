// @vitest-environment node
import { generateKeyPairSync } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// scripts/backup/ sichert Datenbank und Storage verschlüsselt und spielt die Sicherung in ein leeres Projekt ein.
// pg_dump, psql, tar und die Storage-Schnittstelle sind hier Attrappen; der Lauf gegen einen echten Stack steht in
// docs/SETUP.md, "Backups".

const runner = vi.hoisted(() => vi.fn());
vi.mock("../../scripts/backup/lib.mjs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../scripts/backup/lib.mjs")>()),
  run: runner,
}));

import { backup, downloadObjects, dumpArgs } from "../../scripts/backup/backup.mjs";
import { writeKeyPair } from "../../scripts/backup/keygen.mjs";
import {
  DEFAULT_PG_IMAGE,
  copyRowCounts,
  decryptFile,
  encodeObjectPath,
  encryptFile,
  pgCommand,
  pgEnv,
  sha256,
} from "../../scripts/backup/lib.mjs";
import { checkManifest, restoreInto } from "../../scripts/backup/restore.mjs";

const pair = (bits: number) =>
  generateKeyPairSync("rsa", {
    modulusLength: bits,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

let keys: ReturnType<typeof pair>;
let other: ReturnType<typeof pair>;
let root: string;
const at = (name: string) => join(root, name);

beforeAll(async () => {
  keys = pair(3072);
  other = pair(3072);
  root = await mkdtemp(join(tmpdir(), "pp-backup-test-"));
});
afterAll(() => rm(root, { recursive: true, force: true }));
beforeEach(() => runner.mockReset());

describe("Verbindung", () => {
  it("verlangt für fremde Rechner TLS und legt das Passwort nur in die Umgebung", () => {
    const env = pgEnv("postgresql://postgres.ref:[YOUR-PASSWORD]@pooler.example.com:5432/postgres", "s3cret");
    expect(env).toEqual({
      PGHOST: "pooler.example.com",
      PGPORT: "5432",
      PGUSER: "postgres.ref",
      PGPASSWORD: "s3cret",
      PGDATABASE: "postgres",
      PGSSLMODE: "require",
    });
    expect(pgEnv("postgresql://postgres:a%40b@127.0.0.1:54322/postgres")).toMatchObject({
      PGPASSWORD: "a@b",
      PGSSLMODE: "disable",
    });
  });

  it("lehnt den Transaktions-Pooler, ein fehlendes Passwort und fremde Adressen ab", () => {
    expect(() => pgEnv("postgresql://u:p@host:6543/postgres")).toThrow(/6543/);
    expect(() => pgEnv("postgresql://postgres:[YOUR-PASSWORD]@host:5432/postgres")).toThrow(/password is missing/);
    expect(() => pgEnv("https://u:p@host/db")).toThrow(/postgresql:\/\//);
    expect(() => pgEnv("nonsense")).toThrow(/not a valid/);
  });

  it("gibt Container nur die Namen der Variablen, nie das Passwort, und erreicht den eigenen Rechner", () => {
    const env = pgEnv("postgresql://postgres:s3cret@127.0.0.1:54322/postgres");
    const command = pgCommand("psql", ["-c", "select 1"], env, DEFAULT_PG_IMAGE);
    expect(command.command).toBe("docker");
    expect(command.args.join(" ")).not.toContain("s3cret");
    expect(command.args).toContain("PGPASSWORD");
    expect(command.env).toMatchObject({ PGHOST: "host.docker.internal" });
    expect(pgCommand("psql", [], env, "none")).toMatchObject({ command: "psql", env });
  });

  it("zieht das Image nur per Digest", () => {
    expect(DEFAULT_PG_IMAGE).toMatch(/^postgres:17@sha256:[0-9a-f]{64}$/);
  });
});

describe("Dump", () => {
  it("nimmt die Konten mit und lässt Sitzungen draußen", () => {
    const args = dumpArgs().join(" ");
    for (const table of ["public.*", "auth.users", "auth.identities", "auth.mfa_factors"]) {
      expect(args).toContain(`-t ${table}`);
    }
    expect(args).toContain("-T public.cli_sessions");
    expect(args).toContain("-T public.cli_device_requests");
  });

  it("zählt die Zeilen der COPY-Blöcke und erkennt einen abgeschnittenen Dump", async () => {
    await writeFile(
      at("data.sql"),
      'COPY auth.users (id) FROM stdin;\n1\n2\n\\.\nCOPY public."projects" (id) FROM stdin;\n\\.\n'
    );
    expect(await copyRowCounts(at("data.sql"))).toEqual({ "auth.users": 2, "public.projects": 0 });
    await writeFile(at("cut.sql"), "COPY auth.users (id) FROM stdin;\n1\n");
    await expect(copyRowCounts(at("cut.sql"))).rejects.toThrow(/incomplete/);
  });

  it("schreibt ohne Konten keine Sicherung", async () => {
    runner.mockImplementation(async (_command, options) => {
      if (options?.outputFile) await writeFile(options.outputFile, "COPY auth.users (id) FROM stdin;\n\\.\n");
      return "[]";
    });
    const env = {
      BACKUP_DATABASE_URL: "postgresql://postgres:p@db.example.com:5432/postgres",
      BACKUP_SUPABASE_URL: "https://example.supabase.co",
      BACKUP_SUPABASE_SECRET_KEY: "key",
      BACKUP_PUBLIC_KEY: keys.publicKey,
      BACKUP_OUT: at("no-accounts"),
      NODE_ENV: "test" as const,
    };
    await expect(backup(env, () => {})).rejects.toThrow(/no accounts/);
    await expect(readdir(at("no-accounts"))).rejects.toThrow();
  });
});

describe("Dateien im Storage", () => {
  const storage = { url: "https://example.supabase.co", key: "key" };
  const object = { bucket: "project-files", name: "a b/ä.txt", metadata: { size: 3, mimetype: "text/plain" } };

  it("lädt unter einer Nummer, merkt Fehlendes und bricht bei falscher Größe ab", async () => {
    await mkdir(at("dl/files"), { recursive: true });
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response("abc"))
      .mockResolvedValueOnce(new Response('{"error":"not_found"}', { status: 400 }));
    const result = await downloadObjects([object, { ...object, name: "weg" }], at("dl"), storage, { fetchImpl });
    expect(result.files).toMatchObject([{ file: "files/0", name: object.name, sha256: sha256(Buffer.from("abc")) }]);
    expect(result.missing).toEqual([{ bucket: "project-files", name: "weg" }]);
    expect(fetchImpl.mock.calls[0][0]).toContain(`/project-files/${encodeObjectPath(object.name)}`);

    const short = vi.fn().mockResolvedValue(new Response("ab"));
    await expect(downloadObjects([object], at("dl"), storage, { fetchImpl: short })).rejects.toThrow(/2 bytes/);
    const denied = vi.fn().mockResolvedValue(new Response("no", { status: 403 }));
    await expect(downloadObjects([object], at("dl"), storage, { fetchImpl: denied })).rejects.toThrow(/403/);
  });
});

describe("Verschlüsselung", () => {
  const secret = Buffer.from("personal data ".repeat(20_000));

  beforeAll(async () => {
    await writeFile(at("plain"), secret);
    await encryptFile(at("plain"), at("sealed"), keys.publicKey);
  });

  it("öffnet nur mit dem passenden privaten Schlüssel", async () => {
    expect((await readFile(at("sealed"))).includes("personal data")).toBe(false);
    await decryptFile(at("sealed"), at("opened"), keys.privateKey);
    expect((await readFile(at("opened"))).equals(secret)).toBe(true);
    await expect(decryptFile(at("sealed"), at("wrong"), other.privateKey)).rejects.toThrow();
    await expect(readFile(at("wrong"))).rejects.toThrow();
  });

  it("lässt nach einem veränderten Byte keine Ausgabe liegen", async () => {
    const bytes = await readFile(at("sealed"));
    bytes[bytes.length - 100] ^= 1;
    await writeFile(at("changed"), bytes);
    await expect(decryptFile(at("changed"), at("half"), keys.privateKey)).rejects.toThrow(/damaged or was changed/);
    await expect(readFile(at("half"))).rejects.toThrow();
  });

  it("erkennt abgeschnittene und fremde Dateien", async () => {
    await writeFile(at("stub"), (await readFile(at("sealed"))).subarray(0, 100));
    await expect(decryptFile(at("stub"), at("o"), keys.privateKey)).rejects.toThrow(/cut off/);
    await expect(decryptFile(at("plain"), at("o"), keys.privateKey)).rejects.toThrow(/not a PromptPrinter backup/);
  });

  it("verlangt mindestens 3072 Bit", async () => {
    await expect(encryptFile(at("plain"), at("weak"), pair(2048).publicKey)).rejects.toThrow(/3072/);
  });

  it("überschreibt nie einen vorhandenen Schlüssel", async () => {
    await mkdir(at("keys"));
    const files = writeKeyPair(at("keys"), "phrase", 3072);
    const first = await readFile(files.privateKey, "utf8");
    expect(first).toContain("ENCRYPTED PRIVATE KEY");
    expect(() => writeKeyPair(at("keys"), undefined, 3072)).toThrow(/EEXIST/);
    expect(await readFile(files.privateKey, "utf8")).toBe(first);
  });
});

describe("Wiederherstellen", () => {
  const target = {
    database: pgEnv("postgresql://postgres:p@127.0.0.1:54322/postgres"),
    url: "http://127.0.0.1:54321",
    key: "key",
  };
  const manifest = { format: 1, createdAt: "x", rows: { "auth.users": 2 }, files: [], missing: [] };

  async function folder(name: string, content: object) {
    await mkdir(at(name), { recursive: true });
    await writeFile(join(at(name), "manifest.json"), JSON.stringify(content));
    await writeFile(join(at(name), "data.sql"), "");
    return at(name);
  }
  const wroteSql = () => runner.mock.calls.filter(([command]) => command.args.includes("--single-transaction")).length;

  it("lehnt ein Ziel mit Daten ab, bevor es etwas schreibt", async () => {
    runner.mockResolvedValue("auth.users 1\n");
    await expect(restoreInto(await folder("full", manifest), target, "none", () => {})).rejects.toThrow(/not empty/);
    expect(wroteSql()).toBe(0);
  });

  it("spielt in ein leeres Ziel ein und vergleicht danach die Zahlen", async () => {
    runner.mockResolvedValueOnce("auth.users 0\n").mockResolvedValueOnce("").mockResolvedValueOnce("auth.users 2\n");
    await restoreInto(await folder("empty", manifest), target, "none", () => {});
    expect(wroteSql()).toBe(1);

    runner.mockResolvedValueOnce("auth.users 0\n").mockResolvedValueOnce("").mockResolvedValueOnce("auth.users 1\n");
    await expect(restoreInto(await folder("short", manifest), target, "none", () => {})).rejects.toThrow(/differ/);
  });

  it("lädt keine Datei hoch, deren Prüfsumme nicht stimmt", async () => {
    runner.mockResolvedValue("auth.users 0\n");
    runner.mockResolvedValueOnce("auth.users 0\n").mockResolvedValueOnce("").mockResolvedValueOnce("auth.users 2\n");
    const entry = { file: "files/0", bucket: "project-files", name: "a", sha256: sha256(Buffer.from("right")) };
    const dir = await folder("checksum", { ...manifest, files: [entry] });
    await mkdir(join(dir, "files"), { recursive: true });
    await writeFile(join(dir, "files", "0"), "wrong");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("wrong"));
    await expect(restoreInto(dir, target, "none", () => {})).rejects.toThrow(/checksum/);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("nimmt keine fremden Namen aus dem Inhaltsverzeichnis in SQL oder Pfade", () => {
    expect(() => checkManifest({ ...manifest, format: 2 })).toThrow(/format/);
    expect(() => checkManifest({ ...manifest, rows: { "public.x; drop table y": 1 } })).toThrow(/table/);
    expect(() => checkManifest({ ...manifest, files: [{ file: "../x", bucket: "avatars" }] })).toThrow(/file/);
    expect(() => checkManifest({ ...manifest, files: [{ file: "files/0", bucket: "a/b" }] })).toThrow(/file/);
  });
});
