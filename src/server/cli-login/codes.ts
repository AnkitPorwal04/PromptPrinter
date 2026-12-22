import "server-only";

import { createHash, randomBytes, randomInt } from "node:crypto";
import { USER_CODE_ALPHABET, USER_CODE_LENGTH } from "@/shared/lib/cli-user-code";
import { cutText } from "@/shared/lib/storable-text";

// The codes of the device login (api/cli). Two codes with two jobs:
//   - the device code belongs to the terminal: 32 bytes of randomness, whoever has it fetches the session after approval.
//     Only its SHA-256 is in the database, so a look at the table does not help.
//   - the user code belongs to the human: eight characters to type in the browser (shared/lib/cli-user-code.ts).

/** How long a request lives: from the device code to pickup. */
export const DEVICE_REQUEST_TTL_MS = 10 * 60 * 1000;

/** How often the terminal should poll, in seconds. The server tells it in the response. */
export const POLL_INTERVAL_SECONDS = 5;

/** Whoever polls more often gets slow_down. Below the target gap, so timing jitter rejects nothing. */
export const MIN_POLL_GAP_MS = 2000;

/** Shape of a device code (32 bytes as base64url). Anything else is no code and costs no query. */
export const DEVICE_CODE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function newDeviceCode(): string {
  return randomBytes(32).toString("base64url");
}

export function hashDeviceCode(deviceCode: string): string {
  return createHash("sha256").update(deviceCode).digest("hex");
}

/** `randomInt` instead of `Math.random()`: uniformly distributed and unpredictable. */
export function newUserCode(): string {
  let code = "";
  for (let i = 0; i < USER_CODE_LENGTH; i += 1) {
    code += USER_CODE_ALPHABET[randomInt(USER_CODE_ALPHABET.length)];
  }
  return code;
}

/**
 * The name the terminal reports, cleaned: without control characters, without half emojis and without characters that switch the reading
 * direction or are invisible (otherwise a different name could be faked on the approval page), whitespace collapsed,
 * cut to 60 characters (the column allows no more). It is only displayed to the user, never treated as trustworthy.
 */
export function cleanClientName(raw: string | undefined): string {
  const name = (raw ?? "")
    .replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cutText(name, 60);
}
