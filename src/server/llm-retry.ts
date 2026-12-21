import "server-only";

import { logEvent } from "@/shared/lib/observability";

// Retries a model call when it fails on something transient.
//
// ─── Why it is needed ──────────────────────────────────────────────────────
// An AI provider is not always reachable: a restart, an overloaded region, a 503 for a few seconds. To the user this looks
// like a broken product, although the same call works two seconds later. Whoever dismisses the error and sends again does
// by hand what happens automatically here. Before this file there were only the provider SDKs' defaults (Anthropic and
// OpenAI 2 retries each, Gemini up to 5), and the Z.ai path via fetch had none at all.
//
// The SDKs' own retries are switched off in llm.ts: two layers that both retry would give up to 3 x 3 attempts, and only
// this one can tell the user that it is taking a bit longer.
//
// ─── What is retried, and what is not ──────────────────────────────────────
// Retried: network drop, 408, 429 (rate limit, not credit), 500, 502, 503, 504, 520 to 524 (Cloudflare), 529 (Anthropic
// "overloaded"). Never retried: anything else (400, 401, 403, 404, 422: wrong key or request, a second attempt changes
// nothing), an empty answer text, a time limit (each attempt cost up to a minute, which added up over the route's runtime)
// and every abort by the user.
//
// ─── Streaming ─────────────────────────────────────────────────────────────
// A stream is only retried up to the FIRST chunk of text. As soon as a word has reached the user, a new attempt would write
// the text from the start and double what was already read. After that errors propagate and the browser keeps the partial text.
//
// ─── Cost ──────────────────────────────────────────────────────────────────
// A turn counts once against the free allowance and daily budget, however many attempts it needs: the reservation is in the
// route before the call. A call that fails with 429 or 5xx is not billed by the provider.

export type RetryPolicy = {
  /** Attempts in total, the first included. 3 means: at most 2 retries. */
  maxAttempts: number;
  /** Wait before the first retry, doubling per attempt. */
  baseDelayMs: number;
  /** Upper bound for a single wait. Also for Retry-After: whoever wants longer is not waited for. */
  maxDelayMs: number;
};

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 3,
  baseDelayMs: 700,
  maxDelayMs: 4000,
};

export type RetryEvent = {
  /** The attempt that just failed (1-based). */
  failedAttempt: number;
  maxAttempts: number;
  delayMs: number;
  /** Kurzer, geloggter Grund, nie Nutzertext: "http_503", "network", ... */
  reason: string;
};

export type RetryOptions = {
  policy?: Partial<RetryPolicy>;
  /** The user's abort. Never retried afterwards, and the wait ends immediately. */
  signal?: AbortSignal;
  /** Provider for the log line, no secret. */
  label?: string;
  /** Called before waiting, so the route can tell the browser "this takes a bit longer". */
  onRetry?: (event: RetryEvent) => void;
  /** Tests only. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
};

// ─── Reading errors ────────────────────────────────────────────────────────

/**
 * The HTTP status of a provider error. Covers both forms thrown here: an SDK error object (Anthropic, OpenAI and Gemini
 * carry `.status`) and the self-built errors of the fetch paths, always in the format "<provider> <status>: <detail>".
 */
export function extractStatusCode(err: unknown): number | null {
  if (err && typeof err === "object") {
    const withStatus = err as { status?: unknown; statusCode?: unknown };
    if (typeof withStatus.status === "number") return withStatus.status;
    if (typeof withStatus.statusCode === "number") return withStatus.statusCode;
  }
  if (err instanceof Error) {
    const match = err.message.match(/^\S+\s(\d{3}):/);
    if (match) return Number(match[1]);
  }
  return null;
}

/**
 * How long the provider asks for patience (Retry-After), in milliseconds. Arrives either as `retryAfterMs` on our own errors
 * (llm.ts reads the header there) or as `headers` on an SDK error. The header is either a number of seconds or a date.
 */
export function extractRetryAfterMs(err: unknown, now: number = Date.now()): number | null {
  if (!err || typeof err !== "object") return null;
  const own = (err as { retryAfterMs?: unknown }).retryAfterMs;
  if (typeof own === "number" && Number.isFinite(own) && own >= 0) return own;

  const headers = (err as { headers?: unknown }).headers;
  let raw: string | null | undefined;
  if (headers && typeof (headers as { get?: unknown }).get === "function") {
    raw = (headers as { get: (name: string) => string | null }).get("retry-after");
  } else if (headers && typeof headers === "object") {
    const value = (headers as Record<string, unknown>)["retry-after"];
    raw = typeof value === "string" ? value : undefined;
  }
  return parseRetryAfter(raw, now);
}

/** "2" is two seconds, a date is the point in time. Anything else counts as not given. */
export function parseRetryAfter(raw: string | null | undefined, now: number = Date.now()): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.round(Number(trimmed) * 1000);
  const date = Date.parse(trimmed);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

// A 429 is not always a "try again right away": if credit or quota is used up, waiting does not help, and the user should see
// the message at once instead of after three attempts.
const QUOTA_EXHAUSTED =
  /insufficient|balance|billing|recharge|credit|exceeded your current quota|out of (quota|credits)/i;

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524, 529]);

const NETWORK_ERROR_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EPIPE",
  "EAI_AGAIN",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
]);

const NETWORK_MESSAGE =
  /fetch failed|socket hang up|other side closed|\bterminated\b|network (error|connection)|connection (error|reset|closed)|ECONNRESET/i;

function hasNetworkCode(err: unknown, depth = 0): boolean {
  if (!err || typeof err !== "object" || depth > 3) return false;
  const { code, cause } = err as { code?: unknown; cause?: unknown };
  if (typeof code === "string" && NETWORK_ERROR_CODES.has(code)) return true;
  return hasNetworkCode(cause, depth + 1);
}

/** Is this an error that is probably gone on the next attempt? Returns the reason as short text (for the log) or null. */
export function transientReason(err: unknown): string | null {
  if (!err) return null;
  // The user aborted, or the time limit ran out: neither gets better with a second attempt.
  if (err instanceof DOMException && (err.name === "AbortError" || err.name === "TimeoutError")) {
    return null;
  }
  if (err instanceof Error && (err.name === "LlmEmptyReplyError" || err.name === "AbortError")) {
    return null;
  }

  const status = extractStatusCode(err);
  if (status !== null) {
    if (!RETRYABLE_STATUS.has(status)) return null;
    if (status === 429 && err instanceof Error && QUOTA_EXHAUSTED.test(err.message)) return null;
    return `http_${status}`;
  }

  // The provider SDK error for a dropped connection (without status). "APIConnectionTimeoutError" is a time limit and stays out.
  const ctorName = (err as { constructor?: { name?: string } }).constructor?.name ?? "";
  if (ctorName === "APIConnectionError") return "network";

  if (hasNetworkCode(err)) return "network";
  if (err instanceof Error && NETWORK_MESSAGE.test(err.message)) return "network";
  return null;
}

// ─── Warten ────────────────────────────────────────────────────────────────

/**
 * Wait before the next attempt, or null if we should give up. Doubling with "equal jitter" (half fixed, half random), so
 * not all users failing at the same time come back in step. If the provider names a wait itself, it applies as long as it is
 * under the upper bound: whoever asks for 30 seconds is not waited for but gets the honest message at once.
 */
export function nextDelayMs(
  failedAttempt: number,
  policy: RetryPolicy,
  retryAfterMs: number | null,
  random: () => number = Math.random
): number | null {
  if (failedAttempt >= policy.maxAttempts) return null;
  if (retryAfterMs !== null) {
    return retryAfterMs > policy.maxDelayMs ? null : retryAfterMs;
  }
  const ceiling = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** (failedAttempt - 1));
  return Math.round(ceiling / 2 + random() * (ceiling / 2));
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** How often the call ran in total, for the route's log. */
function tagAttempts(err: unknown, attempts: number): void {
  if (err && typeof err === "object") {
    try {
      Object.defineProperty(err, "llmAttempts", { value: attempts, configurable: true });
    } catch {
      // Frozen object: the log then simply goes without the number.
    }
  }
}

export function attemptsOf(err: unknown): number | undefined {
  const value = (err as { llmAttempts?: unknown } | null)?.llmAttempts;
  return typeof value === "number" ? value : undefined;
}

/** A decision after a failed attempt: wait (and report) or give up. */
function decide(err: unknown, failedAttempt: number, opts: RetryOptions): number | null {
  if (opts.signal?.aborted) return null;
  const reason = transientReason(err);
  if (!reason) return null;

  const policy = { ...DEFAULT_RETRY_POLICY, ...opts.policy };
  const delayMs = nextDelayMs(failedAttempt, policy, extractRetryAfterMs(err), opts.random);
  if (delayMs === null) return null;

  logEvent("llm.retry", {
    provider: opts.label,
    failedAttempt,
    maxAttempts: policy.maxAttempts,
    delayMs,
    reason,
  });
  opts.onRetry?.({ failedAttempt, maxAttempts: policy.maxAttempts, delayMs, reason });
  return delayMs;
}

// ─── The two wrappers ──────────────────────────────────────────────────────

/** For a call that returns a finished answer (key test, project analysis). */
export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const sleep = opts.sleep ?? defaultSleep;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const delayMs = decide(err, attempt, opts);
      if (delayMs === null) {
        tagAttempts(err, attempt);
        throw err;
      }
      await sleep(delayMs, opts.signal);
    }
  }
}

/** For a stream of text chunks. Only retries while no chunk has been delivered yet (see "Streaming" above). */
export async function* retryStream(
  start: () => AsyncGenerator<string>,
  opts: RetryOptions = {}
): AsyncGenerator<string> {
  const sleep = opts.sleep ?? defaultSleep;
  for (let attempt = 1; ; attempt++) {
    let delivered = false;
    try {
      for await (const chunk of start()) {
        delivered = true;
        yield chunk;
      }
      return;
    } catch (err) {
      const delayMs = delivered ? null : decide(err, attempt, opts);
      if (delayMs === null) {
        tagAttempts(err, attempt);
        throw err;
      }
      await sleep(delayMs, opts.signal);
    }
  }
}
