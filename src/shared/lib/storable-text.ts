// Text the database takes. Postgres refuses two things in `text` and `jsonb`, and with them the whole row: the null character and half
// an emoji (one UTF-16 surrogate without its partner). The first comes in with pasted terminal output, the second arises when a cut by
// length falls into the middle of an emoji.

const HIGH_HALF_AT_END = /[\ud800-\udbff]$/;
// Without the `u` flag, otherwise the expression would only see whole characters.
const NOT_STORABLE = /\u0000|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** At most `max` UTF-16 units from the start, never half an emoji at the end. */
export function cutText(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, Math.max(0, max)).replace(HIGH_HALF_AT_END, "");
}

/** The text without null characters and without half emojis. */
export function storableText(text: string): string {
  return text.replace(NOT_STORABLE, "");
}
