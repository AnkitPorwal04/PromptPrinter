import "server-only";

// The bounded reader for bodies from outside: the request to a route (request-body.ts) and the response of a foreign server
// (llm/http.ts, and through it the GitHub import).

/**
 * Reads `body` as UTF-8 text, at most `maxBytes`. If the stream delivers more, it aborts and throws what `tooLarge` builds:
 * otherwise the transfer would continue although nobody reads any more.
 */
export async function readCappedStream(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
  tooLarge: () => Error
): Promise<string> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      // Checked before collecting: in memory there is never more than one chunk over the limit.
      if (total > maxBytes) {
        // Without `await`: the error goes out immediately, even if the source takes its time cancelling.
        void reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}
