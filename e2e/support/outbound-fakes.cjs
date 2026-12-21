// Loaded with `node --require` into every process of the test server (e2e/support/env.ts, NODE_OPTIONS): requests to the hosts
// from fakes.cjs are answered by the stand-ins, everything else runs unchanged. Every answered request stands as a JSON line in
// E2E_OUTBOUND_LOG, so a test can check what the server sent. Next puts its own wrapper around this fetch, not the other way round.
/* eslint-disable @typescript-eslint/no-require-imports -- `node --require` loads CommonJS, there is only require here. */
"use strict";

const { appendFileSync } = require("node:fs");
const { FAKED_HOSTS, fakeResponse } = require("./fakes.cjs");

const realFetch = globalThis.fetch;

function hostOf(input) {
  try {
    return new URL(input instanceof Request ? input.url : String(input)).hostname;
  } catch {
    return null;
  }
}

globalThis.fetch = async function e2eFetch(input, init) {
  const host = hostOf(input);
  if (!host || !FAKED_HOSTS.includes(host)) return realFetch.call(this, input, init);

  const request = new Request(input, init);
  const body = request.method === "GET" || request.method === "HEAD" ? "" : await request.text();
  const answer = fakeResponse(request.url, request.method, Object.fromEntries(request.headers), body);
  const log = process.env.E2E_OUTBOUND_LOG;
  if (log) {
    const { pathname } = new URL(request.url);
    appendFileSync(log, `${JSON.stringify({ host, method: request.method, path: pathname, status: answer.status, body })}\n`);
  }
  return new Response(answer.body, { status: answer.status, headers: answer.headers });
};
