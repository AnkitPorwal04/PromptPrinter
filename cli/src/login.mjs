import { hostname } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { ApiError, NetworkError } from "./api.mjs";
import { sanitize } from "./text.mjs";

/** The text for every result of `runLogin`, as keys in `messages.mjs`. */
export const LOGIN_MESSAGES = {
  done: "loginDone",
  denied: "loginDenied",
  expired: "loginExpired",
  invalid: "loginInvalid",
  failed: "loginFailed",
  unavailable: "loginUnavailable",
  cancelled: "loginCancelled",
};

// This many polls in a row may fail on the server (one success resets the count) before login gives up: at five seconds
// apart, about two minutes. That bridges a short outage while the person is still confirming in the browser, and keeps
// them from waiting until the code expires during a long one.
export const MAX_SERVER_FAILURES_IN_ROW = 24;

/** The server says where to go. That is only trusted for the own server, otherwise the known page. */
function verificationAddress(api, uri) {
  try {
    const url = new URL(uri);
    if (url.origin === api.server) return url.href;
  } catch {
  }
  return `${api.server}/cli`;
}

/**
 * Login with a device code: request and show a code, the person confirms in the browser, then fetch the session exactly
 * once. The code is deliberately not in the address (phishing, see main repo). The result is a key of `LOGIN_MESSAGES`.
 */
export async function runLogin({ api, store, print, signal, open, wait = sleep, now = () => Date.now() }) {
  const device = await api.requestDevice(`${hostname()} (promptprinter)`);
  const address = verificationAddress(api, device.verificationUri);
  print.step("loginStart");
  print.step("loginOpen", { url: address });
  print.step("loginCode", { code: sanitize(String(device.userCode)) });
  print.step("loginWarning");
  print.step("loginWaiting");
  open?.(address);

  let interval = Math.max(1, Number(device.interval) || 5);
  const deadline = now() + (Number(device.expiresIn) || 600) * 1000;
  let serverFailures = 0;
  while (now() < deadline) {
    try {
      await wait(interval * 1000, undefined, { signal });
    } catch {
      return "cancelled";
    }
    try {
      const answer = await api.pollToken(device.deviceCode);
      serverFailures = 0;
      if (answer.status === "approved" && answer.session) {
        await store.save(answer.session);
        return "done";
      }
      if (typeof answer.interval === "number") interval = Math.max(1, answer.interval);
    } catch (err) {
      if (err instanceof NetworkError) continue;
      if (!(err instanceof ApiError)) throw err;
      if (err.kind === "slow_down") {
        // As in RFC 8628: whoever is slowed down polls less often, not just equally often.
        interval = Math.max(interval + 5, err.interval ?? 0);
        continue;
      }
      if (err.kind === "rate_limited") {
        interval = Math.max(interval, err.retryAfter ?? interval);
        continue;
      }
      if (isServerFailure(err)) {
        // Polling at the usual interval is harmless: a code is fetched only once, after that the server reports it as `invalid`.
        serverFailures += 1;
        if (serverFailures >= MAX_SERVER_FAILURES_IN_ROW) return "unavailable";
        continue;
      }
      if (err.kind === "denied") return "denied";
      if (err.kind === "expired") return "expired";
      if (err.kind === "invalid") return "invalid";
      return "failed";
    }
  }
  return "expired";
}

/**
 * The server could not answer just now: the route reports `unavailable` (503, e.g. when the database is down), and a
 * status from 500 without a `kind` does not come from it but from the platform in front (e.g. a gateway timeout). `session_failed`
 * stays final, also 503: the code is used up then.
 */
function isServerFailure(err) {
  return err.kind === "unavailable" || (err.status >= 500 && err.kind === null);
}
