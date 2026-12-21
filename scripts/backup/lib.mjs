/**
 * What backup.mjs, restore.mjs and keygen.mjs share. Only Node built-ins: in the run that holds the database's keys no package is installed.
 * Format of a backup (*.ppbak): "PPBAK1\n", length of the wrapped key (2 bytes), the AES key encrypted with RSA-OAEP (SHA-256) to
 * the public key, 12-byte IV, the content (tar.gz) with AES-256-GCM, 16-byte tag. The header is authenticated too (AAD). Only the
 * private key can open it, and that lies neither in the repository nor at GitHub.
 */

import { spawn } from "node:child_process";
import {
  constants,
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
} from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, rm, stat } from "node:fs/promises";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";

/**
 * pg_dump and psql run from this image so their major version matches the database (PostgreSQL 17). Pinned to the digest: the
 * image receives the database password in the run, its content changes only with this line.
 */
export const DEFAULT_PG_IMAGE = "postgres:17@sha256:1b1eb5b6a5814539681da4115da7c68dba070af277f94e0a771b05d3b2ff4b3a";

/**
 * What is backed up: everything in public and the three tables of the sign-in, without which no account gets back in. Sessions and
 * started device sign-ins stay out: a new project doesn't know their tokens.
 */
export const DATA_TABLES = ["public.*", "auth.users", "auth.identities", "auth.mfa_factors"];
export const SKIPPED_TABLES = ["public.cli_sessions", "public.cli_device_requests"];

const MAGIC = Buffer.from("PPBAK1\n");
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MIN_RSA_BITS = 3072;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export function requireEnv(env, name) {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is not set.`);
  return value;
}

/** The connection as PG* variables, so the password stands in no command line. The password may come separately, then the address stays as the Supabase dashboard shows it, with a placeholder. */
export function pgEnv(databaseUrl, password) {
  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error("The database URL is not a valid postgresql:// address.");
  }
  if (!/^postgres(ql)?:$/.test(url.protocol)) throw new Error("The database URL must start with postgresql://.");
  if (url.port === "6543") {
    throw new Error("Port 6543 is the transaction pooler, pg_dump needs the session pooler or a direct connection (5432).");
  }
  const fromUrl = decodeURIComponent(url.password);
  const secret = password || (fromUrl === "[YOUR-PASSWORD]" ? "" : fromUrl);
  if (!secret) throw new Error("The database password is missing.");
  return {
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username) || "postgres",
    PGPASSWORD: secret,
    PGDATABASE: url.pathname.slice(1) || "postgres",
    PGSSLMODE: LOCAL_HOSTS.has(url.hostname) ? "disable" : "require",
  };
}

/** pg_dump or psql, directly ("none") or in a container. From inside the container the own machine is reachable as host.docker.internal, not as localhost. */
export function pgCommand(tool, args, env, image) {
  if (image === "none") return { command: tool, args, env, label: tool };
  const names = Object.keys(env).filter((name) => name.startsWith("PG"));
  const inside = LOCAL_HOSTS.has(env.PGHOST) ? { ...env, PGHOST: "host.docker.internal" } : env;
  return {
    command: "docker",
    args: [
      "run",
      "--rm",
      "-i",
      "--add-host=host.docker.internal:host-gateway",
      ...names.flatMap((name) => ["-e", name]),
      image,
      tool,
      ...args,
    ],
    env: inside,
    label: tool,
  };
}

/** Runs a program. `input` is a sequence of chunks for stdin, `outputFile` takes stdout. */
export async function run({ command, args, env, label = command }, { input, outputFile, cwd } = {}) {
  const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, windowsHide: true });
  const stderr = [];
  const stdout = [];
  child.stderr.on("data", (chunk) => stderr.push(chunk));
  const exit = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  const output = outputFile
    ? pipeline(child.stdout, createWriteStream(outputFile))
    : (child.stdout.on("data", (chunk) => stdout.push(chunk)), Promise.resolve());
  // If the program aborts early, it closes stdin; its message then stands in stderr.
  child.stdin.on("error", () => {});
  const fed = input ? pipeline(input, child.stdin).catch(() => {}) : (child.stdin.end(), Promise.resolve());
  const [code] = await Promise.all([exit, output, fed]);
  if (code !== 0) {
    const detail = Buffer.concat(stderr).toString("utf8").trim().slice(-2000);
    throw new Error(`${label} failed (exit ${code}): ${detail}`);
  }
  return Buffer.concat(stdout).toString("utf8");
}

/** Rows per table from the COPY blocks of a data dump: exactly what the backup contains. */
export async function copyRowCounts(file) {
  const counts = {};
  let table = null;
  const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of lines) {
    if (table) {
      if (line === "\\.") table = null;
      else counts[table] += 1;
      continue;
    }
    const head = line.match(/^COPY ([\w".]+) \(.*\) FROM stdin;$/);
    if (head) {
      table = head[1].replaceAll('"', "");
      counts[table] = 0;
    }
  }
  if (table) throw new Error("The data dump ends inside a table: it is incomplete.");
  return counts;
}

/** Each segment encoded on its own, the slashes stay the folders. */
export function encodeObjectPath(name) {
  return name.split("/").map(encodeURIComponent).join("/");
}

export function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

/** A request to the storage API with the secret key; try 5xx and network errors three times. */
export async function storageFetch(baseUrl, key, path, init = {}, { fetchImpl = fetch, delayMs = 2000 } = {}) {
  const url = `${baseUrl.replace(/\/+$/, "")}/storage/v1/object/${path}`;
  const headers = { apikey: key, authorization: `Bearer ${key}`, ...init.headers };
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetchImpl(url, { ...init, headers });
      if (response.status < 500 || attempt === 3) return response;
    } catch (error) {
      if (attempt === 3) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}

export async function encryptFile(input, output, publicKeyPem) {
  const publicKey = createPublicKey(publicKeyPem);
  if (publicKey.asymmetricKeyType !== "rsa" || publicKey.asymmetricKeyDetails.modulusLength < MIN_RSA_BITS) {
    throw new Error(`The public key must be an RSA key with at least ${MIN_RSA_BITS} bits.`);
  }
  const key = randomBytes(32);
  const iv = randomBytes(IV_BYTES);
  const wrapped = publicEncrypt({ key: publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, key);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(wrapped.length);
  const header = Buffer.concat([MAGIC, length, wrapped, iv]);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(header);
  await pipeline(
    createReadStream(input),
    async function* (source) {
      yield header;
      for await (const chunk of source) yield cipher.update(chunk);
      yield cipher.final();
      yield cipher.getAuthTag();
    },
    createWriteStream(output)
  );
}

export async function decryptFile(input, output, privateKeyPem, passphrase) {
  const { size } = await stat(input);
  const handle = await open(input, "r");
  let header, tag, key, iv;
  try {
    // What goes beyond the end of the file stays null; the size check below is there for that.
    const read = async (length, position) => {
      const buffer = Buffer.alloc(length);
      await handle.read(buffer, 0, length, position);
      return buffer;
    };
    const start = await read(MAGIC.length + 2, 0);
    if (!start.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("This is not a PromptPrinter backup file.");
    const wrappedLength = start.readUInt16BE(MAGIC.length);
    header = await read(MAGIC.length + 2 + wrappedLength + IV_BYTES, 0);
    if (size < header.length + TAG_BYTES) throw new Error("The backup file is cut off.");
    tag = await read(TAG_BYTES, size - TAG_BYTES);
    const privateKey = createPrivateKey({ key: privateKeyPem, passphrase });
    key = privateDecrypt(
      { key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" },
      header.subarray(MAGIC.length + 2, MAGIC.length + 2 + wrappedLength)
    );
    iv = header.subarray(header.length - IV_BYTES);
  } finally {
    await handle.close();
  }
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(header);
  decipher.setAuthTag(tag);
  try {
    // final() throws if a byte was changed; then no half output stays behind.
    await pipeline(
      createReadStream(input, { start: header.length, end: size - TAG_BYTES - 1 }),
      decipher,
      createWriteStream(output)
    );
  } catch (error) {
    await rm(output, { force: true });
    throw new Error("The backup file is damaged or was changed: it does not decrypt cleanly.", { cause: error });
  }
}
