/**
 * Re-encrypts the stored BYOK keys (user_api_keys.encrypted_key) on a rotation of API_KEY_ENCRYPTION_SECRET: the old secret stands
 * in API_KEY_ENCRYPTION_SECRET_PREVIOUS, the new one in API_KEY_ENCRYPTION_SECRET. Flow (docs/SETUP.md, "Rotating the BYOK secret"):
 *   1. Generate a new secret (at least 32 characters of randomness, see .env.example).
 *   2. In Vercel: PREVIOUS = old secret, API_KEY_ENCRYPTION_SECRET = new secret. Deploy. From now on the app opens both, but writes only under the new one.
 *   3. This script as a dry run (without --apply). It counts, writes nothing.
 *   4. Re-encrypt with --apply.
 *   5. Dry run once more: "offen: 0".
 *   6. Delete PREVIOUS in Vercel, deploy.
 * Without PREVIOUS the dry run is a pure check: every row must open under the current secret.
 * Why at all: getUserOverride() reports a key the secret doesn't open as "unreadable", and that account's chat is rejected. So a
 * row stays readable until it is re-encrypted, and only afterwards can the old secret really go.
 * Usage (the values do NOT stand in an .env file the script reads: it should never run against the wrong database by accident,
 * so they have to be passed deliberately):
 *   SUPABASE_URL=https://<project>.supabase.co \
 *   SUPABASE_SERVICE_ROLE_KEY=... \
 *   API_KEY_ENCRYPTION_SECRET=<current> \
 *   API_KEY_ENCRYPTION_SECRET_PREVIOUS=<old, only on a rotation> \
 *   node scripts/rotate-byok-secret.mjs [--apply]
 * It never prints a key, a secret or a ciphertext, only numbers and row IDs. Every row is read back before writing, and writing
 * happens only while the old ciphertext still stands in the row (if the user saved anew in the meantime, their value stays).
 * Exit: 0 all done · 1 rows are open (dry run) or a write failed · 2 wrong call/database error · 3 rows that NO secret opens (the
 *       user must enter the key again; the script never deletes anything).
 * The encryption here is a copy of src/server/security/crypto.ts, because a TypeScript module with `server-only` is no script
 * import. tests/guards/rotate-byok-secret.test.ts pins both against each other: a value from one must open with the other. Like the
 * app the script reads only `pp2.…`; a value without the prefix counts as readable by none.
 */

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const FORMAT_PREFIX = "pp2";
const HKDF_NO_SALT = Buffer.alloc(0);
const KEY_INFO = "promptprinter/byok/v2/aes-256-gcm";
const KID_INFO = "promptprinter/byok/v2/key-id";

/** As src/server/env.ts: below this the script doesn't re-encrypt, otherwise everything would lie under a weak value afterwards. */
export const MIN_SECRET_LENGTH = 32;

const hkdf = (secret, info, length) => Buffer.from(hkdfSync("sha256", secret, HKDF_NO_SALT, info, length));

export const keyId = (secret) => hkdf(secret, KID_INFO, 4).toString("hex");

const additionalData = ({ user_id, provider }) => Buffer.from(`${user_id}|${provider}`, "utf8");

/** @param {{ user_id: string, provider: string }} row the row the value is bound to */
export function encryptWith(secret, plaintext, row) {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, hkdf(secret, KEY_INFO, 32), iv);
  cipher.setAAD(additionalData(row));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const payload = Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url");
  return `${FORMAT_PREFIX}.${keyId(secret)}.${payload}`;
}

/** Plaintext or null (foreign format, wrong secret, foreign row, damaged value). Never throws. */
export function decryptWith(secret, blob, row) {
  if (!blob.startsWith(`${FORMAT_PREFIX}.`)) return null;
  const [, kid, payload] = blob.split(".");
  if (kid !== keyId(secret)) return null;
  try {
    const raw = Buffer.from(payload ?? "", "base64url");
    const decipher = createDecipheriv(ALGORITHM, hkdf(secret, KEY_INFO, 32), raw.subarray(0, IV_LENGTH));
    decipher.setAuthTag(raw.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH));
    decipher.setAAD(additionalData(row));
    return Buffer.concat([decipher.update(raw.subarray(IV_LENGTH + TAG_LENGTH)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/**
 * In what state is a row?
 *   "current"    the current secret opens it, nothing to do
 *   "open"       only the old secret opens it: must be re-encrypted
 *   "unreadable" no secret opens it
 * @returns {{ state: "current" | "open" | "unreadable", plaintext?: string }}
 */
export function classify(row, { current, previous }) {
  if (decryptWith(current, row.encrypted_key, row) !== null) return { state: "current" };
  const plaintext = previous ? decryptWith(previous, row.encrypted_key, row) : null;
  return plaintext !== null ? { state: "open", plaintext } : { state: "unreadable" };
}

const PAGE = 1000;

async function api(deps, path, init = {}) {
  const response = await deps.fetchImpl(`${deps.base}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: deps.serviceKey, authorization: `Bearer ${deps.serviceKey}`, ...init.headers },
  });
  if (!response.ok) {
    // The response text may contain rows: only the status goes into the message.
    throw new Error(`Supabase antwortete ${response.status} auf ${init.method ?? "GET"} ${path.split("?")[0]}`);
  }
  return response;
}

async function loadRows(deps) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const response = await api(deps, "user_api_keys?select=id,user_id,provider,encrypted_key&order=id.asc", {
      headers: { range: `${from}-${from + PAGE - 1}` },
    });
    const page = await response.json();
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

/**
 * The whole flow, without process.exit and with an adjustable fetch, so a test can run it against a fake database. Returns the exit code (meaning in the header comment).
 * @param {{ apply?: boolean, base: string, serviceKey: string, current: string, previous?: string,
 *           fetchImpl?: typeof fetch, log?: (line: string) => void, logError?: (line: string) => void }} options
 */
export async function run(options) {
  const { apply = false, current, previous = "", log = console.log, logError = console.error } = options;
  const deps = {
    base: options.base.replace(/\/+$/, ""),
    serviceKey: options.serviceKey,
    fetchImpl: options.fetchImpl ?? fetch,
  };

  const missing = [
    ["SUPABASE_URL", deps.base],
    ["SUPABASE_SERVICE_ROLE_KEY", deps.serviceKey],
    ["API_KEY_ENCRYPTION_SECRET", current],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length > 0) {
    logError(`rotate-byok-secret: fehlt: ${missing.join(", ")} (siehe Kopfkommentar).`);
    return 2;
  }
  if (current.length < MIN_SECRET_LENGTH) {
    logError(`rotate-byok-secret: API_KEY_ENCRYPTION_SECRET ist kürzer als ${MIN_SECRET_LENGTH} Zeichen.`);
    return 2;
  }
  if (previous === current) {
    logError("rotate-byok-secret: altes und neues Secret sind gleich. Für eine reine Prüfung PREVIOUS weglassen.");
    return 2;
  }

  let rows;
  try {
    rows = await loadRows(deps);
  } catch (error) {
    logError(`rotate-byok-secret: ${error instanceof Error ? error.message : error}`);
    return 2;
  }

  const result = { current: 0, open: [], unreadable: [] };
  for (const row of rows) {
    const verdict = classify(row, { current, previous });
    if (verdict.state === "current") result.current += 1;
    else if (verdict.state === "open") result.open.push({ ...row, plaintext: verdict.plaintext });
    else result.unreadable.push(row.id);
  }

  log(`Zeilen gesamt:        ${rows.length}`);
  log(`  fertig:             ${result.current}`);
  log(`  offen:              ${result.open.length}  (nur unter dem alten Secret lesbar)`);
  log(`  von keinem lesbar:  ${result.unreadable.length}`);
  if (result.unreadable.length > 0) {
    log(`  Zeilen-IDs: ${result.unreadable.join(", ")} (Nutzer muss den Key neu eingeben)`);
  }

  let failed = 0;
  let written = 0;
  if (apply && result.open.length > 0) {
    for (const row of result.open) {
      const fresh = encryptWith(current, row.plaintext, row);
      // Read back before writing: a value the current secret doesn't open itself must never go into the database.
      if (decryptWith(current, fresh, row) !== row.plaintext) {
        failed += 1;
        logError(`  Zeile ${row.id}: Rücklese-Probe fehlgeschlagen, nicht geschrieben.`);
        continue;
      }
      try {
        // Write only while the OLD ciphertext still stands in the row: if the user saved anew in between, their value wins.
        const response = await api(
          deps,
          `user_api_keys?id=eq.${encodeURIComponent(row.id)}&encrypted_key=eq.${encodeURIComponent(row.encrypted_key)}&select=id`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json", prefer: "return=representation" },
            body: JSON.stringify({ encrypted_key: fresh }),
          }
        );
        const updated = await response.json();
        if (updated.length === 1) written += 1;
        else log(`  Zeile ${row.id}: inzwischen geändert, übersprungen (beim nächsten Lauf erneut).`);
      } catch (error) {
        failed += 1;
        logError(`  Zeile ${row.id}: ${error instanceof Error ? error.message : error}`);
      }
    }
    log(`\numgeschlüsselt: ${written} · fehlgeschlagen: ${failed}`);
  } else if (!apply && result.open.length > 0) {
    log("\nProbelauf, nichts geschrieben. Mit --apply umschlüsseln.");
  }

  if (failed > 0) return 1;
  if (result.unreadable.length > 0) return 3;
  if (apply) {
    log('\nJetzt ohne --apply erneut prüfen. Erst wenn dort "offen: 0" steht, ist das alte Secret entbehrlich.');
    return 0;
  }
  if (result.open.length > 0) return 1;
  log("\nFertig: das aktuelle Secret öffnet jede Zeile.");
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const code = await run({
    apply: process.argv.includes("--apply"),
    base: process.env.SUPABASE_URL ?? "",
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
    current: process.env.API_KEY_ENCRYPTION_SECRET ?? "",
    previous: process.env.API_KEY_ENCRYPTION_SECRET_PREVIOUS ?? "",
  });
  process.exit(code);
}
