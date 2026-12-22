// The size limits of a chat turn in one place: composer (browser), Zod schema (the request's contract) and /api/chat (cut before
// checking) stick to the same numbers. Without zod so browser code can import them without loading zod: lib/schemas.ts imports from
// here, not the other way round.

import { cutText } from "@/shared/lib/storable-text";

/**
 * Maximum number of messages in a request. /api/chat cuts a longer history to the newest before the check (normalizeTranscript),
 * otherwise every further turn in a long chat would fail. At most CHAT_HISTORY_LIMIT of these go to the model, the rest is slack.
 */
export const MAX_TRANSCRIPT_MESSAGES = 24;

/** Longest message of a user. The composer limits the field, the schema rejects a direct POST. */
export const MAX_USER_MESSAGE_CHARS = 8000;

/**
 * Longest reply that is stored and sent along again, longer ones are cut. Higher than the limit for users because the model's output
 * budget determines it (DEFAULT_MAX_OUTPUT_TOKENS in server/llm/config.ts, about 20,000 to 25,000 characters): whoever raises the
 * budget checks this number too.
 */
export const MAX_ASSISTANT_MESSAGE_CHARS = 40000;

/** How many messages a chat page loads, the newest. It doesn't show older ones, there is no loading more. */
export const MESSAGE_LOAD_LIMIT = 300;

/** How many saved prompts chat pages and /prompts load at most: otherwise the query would grow with the account. */
export const SAVED_PROMPTS_LOAD_LIMIT = 200;

/**
 * How many rows the lists of chats and projects show at most. The list pages read one row more with `.range(0, LIST_LOAD_LIMIT)` so
 * splitAtLimit can say whether something is missing.
 */
export const LIST_LOAD_LIMIT = 100;

/**
 * Splits a list read one row too far into the rows shown and "there is more". That way no second query with `count` is needed to
 * tell "exactly at the limit" from "above".
 */
export function splitAtLimit<T>(rows: T[], limit: number = LIST_LOAD_LIMIT): {
  items: T[];
  hasMore: boolean;
} {
  return { items: rows.slice(0, limit), hasMore: rows.length > limit };
}

/** Cuts `s` to at most `max` characters, the ellipsis included: otherwise the result would exceed the limit. */
export function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return max < 1 ? "" : `${cutText(s, max - 1)}…`;
}

// Attachments of a chat message (photos and files)
//
// Like the limits above, enforced in several places: composer (so nothing impermissible is uploaded in the first place), Zod schema
// (the route's contract) and the route itself (magic bytes, storage quota). Migration 0045 mirrors the column limits and those of the bucket.

/** How many attachments a single message may carry. */
export const MAX_ATTACHMENTS_PER_MESSAGE = 4;

/**
 * Longest edge of an image as it goes to the model. The browser scales larger images down before sending: models shrink them
 * themselves anyway (Anthropic recommends at most ~1568 px), anything above costs only upload and input tokens without Finn
 * recognising more.
 */
export const MAX_ATTACHMENT_IMAGE_EDGE = 1568;

/** An image after scaling. A screenshot is typically 150-500 KB. */
export const MAX_ATTACHMENT_IMAGE_BYTES = 1024 * 1024; // 1 MB

/** A text file, in bytes. The same limit as text files in a project. */
export const MAX_ATTACHMENT_TEXT_BYTES = 200 * 1024; // 200 KB

/**
 * Sum of all attachments of ONE message, raw bytes. The attachments travel as Base64 in the JSON body (+33 %), and Vercel accepts a
 * body of at most 4.5 MB for functions: 2 MB raw is about 2.7 MB Base64, the rest is left to the history.
 */
export const MAX_ATTACHMENTS_REQUEST_BYTES = 2 * 1024 * 1024;

/**
 * How much attachment storage an account may occupy in total. The bucket is private and belongs to the operator, without this limit
 * it would be unlimited per account (at 100 MB that is about 300 screenshots). When chats are deleted the space is freed again.
 */
export const MAX_ATTACHMENT_STORAGE_PER_USER = 100 * 1024 * 1024;

/** At most this many images go into ONE model call, newest first. */
export const MAX_MODEL_IMAGES = 4;

/**
 * How much of a text file Finn reads. The model pays for every character again on every turn where the file is still in the
 * history, and "don't burn credits" is this product's promise: a 200 KB log is cut instead of sent in full every time.
 */
export const ATTACHMENT_TEXT_CHARS_PER_FILE = 12_000;

/** Upper limit for all attachment text in a single model call. */
export const ATTACHMENT_TEXT_CHARS_TOTAL = 24_000;
