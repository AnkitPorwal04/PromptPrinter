/**
 * Erzeugt das Schlüsselpaar der Sicherungen. Der private Schlüssel gehört in den Passwort-Manager und sonst
 * nirgends hin: ohne ihn ist jede Sicherung verloren. Der öffentliche darf jeder sehen, er kann nur verschlüsseln.
 *
 * Aufruf: node scripts/backup/keygen.mjs [zielordner]     (Standard: der Benutzerordner)
 * Mit BACKUP_KEY_PASSPHRASE wird der private Schlüssel zusätzlich mit diesem Passwort verschlüsselt.
 */

import { generateKeyPairSync } from "node:crypto";
import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function writeKeyPair(folder, passphrase, bits = 4096) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: bits,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: {
      type: "pkcs8",
      format: "pem",
      ...(passphrase ? { cipher: "aes-256-cbc", passphrase } : {}),
    },
  });
  const files = {
    privateKey: join(folder, "promptprinter-backup-private.pem"),
    publicKey: join(folder, "promptprinter-backup-public.pem"),
  };
  // "wx": ein vorhandener Schlüssel wird nie überschrieben.
  writeFileSync(files.privateKey, privateKey, { flag: "wx", mode: 0o600 });
  writeFileSync(files.publicKey, publicKey, { flag: "wx" });
  return files;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    const files = writeKeyPair(resolve(process.argv[2] ?? homedir()), process.env.BACKUP_KEY_PASSPHRASE);
    console.log(`Private key: ${files.privateKey}`);
    console.log(`Public key:  ${files.publicKey}`);
    console.log("Store the private key in your password manager, then delete that file.");
  } catch (error) {
    console.error(error.code === "EEXIST" ? "A key file is already there; nothing was overwritten." : error.message);
    process.exitCode = 1;
  }
}
