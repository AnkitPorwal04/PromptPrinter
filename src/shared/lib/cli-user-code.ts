// The user code of the device sign-in (terminal app): eight characters someone types from the terminal's screen into the browser.
// Server (create, check) and confirmation page (input mask) need the same definition, so it lives here and not in either layer.
//
// Without vowels (no words arise) and without anything one confuses (no 0, 1, I, O): 20 consonants and the digits 2 to 9 are 28
// characters, at eight places about 38 bits. That withstands ten minutes of validity and the approval's rate limit (about ten
// attempts per minute and user). Migration 0050 checks the same set (cli_device_requests_user_code_format).

export const USER_CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ23456789";
export const USER_CODE_LENGTH = 8;

/**
 * Brings an input into the form in which the code is stored: without spaces and hyphen, in upper case. `null` if it is no valid
 * code afterwards (wrong length, a character that never occurs).
 */
export function normalizeUserCode(input: string): string | null {
  const code = input.replace(/[\s-]+/g, "").toUpperCase();
  if (code.length !== USER_CODE_LENGTH) return null;
  for (const char of code) if (!USER_CODE_ALPHABET.includes(char)) return null;
  return code;
}

/** `BCDFGHJK` becomes `BCDF-GHJK`, that is how eight characters are best read off. */
export function formatUserCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}
