// Reads the response stream of POST /api/chat: `event: <name>\ndata: <JSON>\n\n`. Bytes arrive in arbitrary pieces, even
// in the middle of a character or a line, hence the single decoder in stream mode and the buffer. An event that is
// incomplete at the end is dropped: without a blank line it is not finished, and the caller notices the missing `done`
// and knows the connection dropped.
export async function* parseSse(stream) {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of stream) {
    buffer += decoder.decode(chunk, { stream: true });
    let boundary;
    while ((boundary = nextBoundary(buffer)) !== null) {
      const block = buffer.slice(0, boundary.start);
      buffer = buffer.slice(boundary.end);
      const parsed = parseBlock(block);
      if (parsed) yield parsed;
    }
  }
}

function nextBoundary(buffer) {
  const match = /\r?\n\r?\n/.exec(buffer);
  return match ? { start: match.index, end: match.index + match[0].length } : null;
}

function parseBlock(block) {
  let event = "message";
  const data = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
  }
  return data.length > 0 ? { event, data: data.join("\n") } : null;
}

// The contract lives in the main repo (shared/lib/chat-stream.ts); scripts/check-contract.mjs flags when it changes. As
// there: unknown is `unknown` and skipped, so the server can add events without breaking old programs; malformed is
// `invalid`, a protocol error.
const READERS = {
  meta: (d) => optionalStrings(d, ["conversationId", "userMessageId"]),
  status: (d) => typeof d.phase === "string" && optionalCounts(d, ["attempt", "maxAttempts"]),
  delta: (d) => typeof d.text === "string",
  done: (d) =>
    optionalStrings(d, ["conversationId", "assistantMessageId", "persistError"]) && optionalBooleans(d, ["truncated"]),
  error: (d) => typeof d.detail === "string",
};

function optionalStrings(data, fields) {
  return fields.every((field) => data[field] === undefined || typeof data[field] === "string");
}

function optionalBooleans(data, fields) {
  return fields.every((field) => data[field] === undefined || typeof data[field] === "boolean");
}

// The attempts in `status` go to the terminal as text ("retry (2 of 3)"). The contract only says number; here a small
// whole number is required: JSON also allows fractions, huge numbers and 1e999 (Infinity), and the server only counts a
// handful of attempts.
const MAX_COUNT = 100;

function optionalCounts(data, fields) {
  return fields.every((field) => data[field] === undefined || isCount(data[field]));
}

function isCount(value) {
  return Number.isInteger(value) && value >= 0 && value <= MAX_COUNT;
}

export function readChatEvent(event, data) {
  if (!Object.hasOwn(READERS, event)) return { kind: "unknown", event };
  let json;
  try {
    json = JSON.parse(data);
  } catch {
    return { kind: "invalid", event };
  }
  if (json === null || typeof json !== "object" || !READERS[event](json)) return { kind: "invalid", event };
  return { kind: "event", event, data: json };
}
