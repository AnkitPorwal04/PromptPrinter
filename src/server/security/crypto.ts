import "server-only";

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "crypto";

// Encrypts the users' API keys (BYOK, settings) before they go into the database (user_api_keys.encrypted_key). AES-256-GCM:
// a modified ciphertext fails loudly on decryption instead of silently returning nonsense that would then go to a provider as
// an API key.
//
// API_KEY_ENCRYPTION_SECRET lives only in the server's environment, never in the database and never in the source: even a
// complete dump of the table is useless without it. Without the value there is no encryption, not even in development
// (generate a throwaway value: .env.example). Its strength is checked by env.ts at startup.
//
// A stored value looks like this: `pp2.<kid>.<base64url(iv + tag + ciphertext)>`.
//   - The key is derived from the secret by HKDF with a context string. No password KDF and no salt: the secret is long
//     randomness (env.ts), and HKDF needs neither for that (RFC 5869, section 3.1).
//   - `kid` names the secret: four bytes from the same HKDF, from which nothing can be computed back. That is how decrypt()
//     finds the right secret during a rotation without trying.
//   - `user_id|provider` go in as additional authenticated data. A value can only be opened in its own row; swapping two
//     ciphertexts in the table fails on the tag.
//
// decrypt() only opens this format. Every other value throws, including a base64 value without prefix and without binding to
// the row: getUserOverride() reports it as unreadable, and the user enters the key again.
//
// scripts/rotate-byok-secret.mjs carries a copy of this, tests/guards/rotate-byok-secret.test.ts pins both against each other.

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // the length recommended for GCM
const TAG_LENGTH = 16;

const FORMAT_PREFIX = "pp2";
const HKDF_NO_SALT = Buffer.alloc(0);
const KEY_INFO = "promptprinter/byok/v2/aes-256-gcm";
const KID_INFO = "promptprinter/byok/v2/key-id";

/** The row a value belongs to. */
export type KeyBinding = { userId: string; provider: string };

function hkdf(secret: string, info: string, length: number): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, HKDF_NO_SALT, info, length));
}

const deriveKey = (secret: string) => hkdf(secret, KEY_INFO, 32);
const keyId = (secret: string) => hkdf(secret, KID_INFO, 4).toString("hex");
const additionalData = ({ userId, provider }: KeyBinding) => Buffer.from(`${userId}|${provider}`, "utf8");

function currentSecret(): string {
  const secret = process.env.API_KEY_ENCRYPTION_SECRET;
  if (!secret) throw new Error("API_KEY_ENCRYPTION_SECRET is not configured");
  return secret;
}

/**
 * The old secret during a rotation, otherwise null. With API_KEY_ENCRYPTION_SECRET_PREVIOUS decrypt() still reads values
 * under the old secret and encrypt() already writes under the new one; scripts/rotate-byok-secret.mjs re-encrypts the rest,
 * after which the variable goes away. Without a current secret it is no substitute for one.
 */
function previousSecret(): string | null {
  const previous = process.env.API_KEY_ENCRYPTION_SECRET_PREVIOUS;
  const current = process.env.API_KEY_ENCRYPTION_SECRET;
  if (!previous || !current || previous === current) return null;
  return previous;
}

/** Encrypts `plaintext` for exactly this row. The result belongs in `encrypted_key`. */
export function encrypt(plaintext: string, binding: KeyBinding): string {
  const secret = currentSecret();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, deriveKey(secret), iv);
  cipher.setAAD(additionalData(binding));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const payload = Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url");
  return `${FORMAT_PREFIX}.${keyId(secret)}.${payload}`;
}

/**
 * Undoes `encrypt`. Throws on a foreign format, wrong secret, modified data or a foreign row (GCM tag). Every throw means:
 * this key is not usable, no attempt to salvage part of it.
 */
export function decrypt(blob: string, binding: KeyBinding): string {
  if (!blob.startsWith(`${FORMAT_PREFIX}.`)) throw new Error("unsupported key format");
  const [, kid, payload] = blob.split(".");
  const secret = [currentSecret(), previousSecret()].find((candidate) => candidate && keyId(candidate) === kid);
  if (!secret) throw new Error("no configured secret matches this key id");

  const raw = Buffer.from(payload ?? "", "base64url");
  const decipher = createDecipheriv(ALGORITHM, deriveKey(secret), raw.subarray(0, IV_LENGTH));
  decipher.setAuthTag(raw.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH));
  decipher.setAAD(additionalData(binding));
  return Buffer.concat([decipher.update(raw.subarray(IV_LENGTH + TAG_LENGTH)), decipher.final()]).toString("utf8");
}
