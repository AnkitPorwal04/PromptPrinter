/**
 * Versions of saved prompts in the browser and on the server. The database creates the versions itself (migration 0061, trigger on
 * `saved_prompts`); only the shapes both sides share stand here.
 */

/** A saved prompt for which saving in the chat offers a new version (server/prompt-version-target.ts). */
export type VersionTarget = { id: string; title: string; prompt: string };

/**
 * Number and time of a row of `saved_prompt_versions`: that much the history on the card reads for the selection. It fetches the
 * text only for the two versions it compares.
 */
export type PromptVersion = { version: number; createdAt: string };

/** How many versions the history shows at once, the older ones on request. */
export const VERSIONS_PAGE = 20;

/**
 * Does saving offer a new version? Only if there is a candidate and the text differs from its current version: the same text would
 * create no version in the database anyway.
 */
export function offersNewVersion(target: VersionTarget | null | undefined, prompt: string): target is VersionTarget {
  return Boolean(target && target.prompt !== prompt);
}
