import "@testing-library/jest-dom/vitest";
import * as webStreams from "node:stream/web";
import { afterAll, afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => {
  cleanup();
});

// In the `vmThreads` pool every file gets its own window, but all files of a worker share `process.env`. Without the reset, a set
// Turnstile key, say, would keep applying in the next file.
const environment = { ...process.env };
afterAll(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in environment)) delete process.env[key];
  }
  Object.assign(process.env, environment);
});

// Only the jsdom projects load this file (vitest.config.ts); the check keeps it harmless anyway in an environment without a DOM.
if (typeof Element !== "undefined") {
  // The vm context (pool `vmThreads`) lacks Node's web streams, `@google/genai` needs them as early as loading.
  for (const name of ["ReadableStream", "WritableStream", "TransformStream", "TextDecoderStream", "TextEncoderStream"] as const) {
    if (!(name in globalThis)) {
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: webStreams[name] });
    }
  }

  // jsdom doesn't implement the Blob-URL APIs — several components (file
  // download buttons) call these, so stub them once globally instead of in
  // every test file that touches a download button.
  if (typeof URL.createObjectURL !== "function") {
    URL.createObjectURL = () => "blob:mock";
  }
  if (typeof URL.revokeObjectURL !== "function") {
    URL.revokeObjectURL = () => {};
  }

  // jsdom doesn't implement scroll methods either — several components call
  // scrollIntoView to keep the chat transcript in view.
  if (typeof Element.prototype.scrollIntoView !== "function") {
    Element.prototype.scrollIntoView = () => {};
  }
}
