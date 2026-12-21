// Structured logging and the one seam for error reporting.
//
// The whole observability stack used to be five scattered console.error calls.
// That meant an error at a user was invisible, and — the finding that prompted
// this — the anonymous-chat hole would have surfaced first on the
// provider's invoice, weeks later. For a solo project without an on-call
// rotation, telemetry is not a nice-to-have; it is the substitute for the team
// that would otherwise notice.
//
// Deliberately vendor-free. Everything goes out as one JSON line per event, so
// any log drain (the hosting platform's own, Axiom, Sentry, Better Stack, …)
// can pick it up later by parsing stdout, and captureError below is the single
// call site to hand to whichever SDK gets chosen. Picking that vendor is a
// business decision, not a code one, so it is left open on purpose rather than
// guessed at.
//
// Events also go to an alert webhook when ALERT_WEBHOOK_URL is set, so a
// production incident reaches a human instead of only a log file — see
// server/observability/alerting.ts for why that is a webhook rather than a vendor SDK.
//
// PRIVACY: message content NEVER goes into a log line. Not the user's prompt,
// not the model's reply, not the contents of an attached file. Those are the
// most sensitive thing this product touches, they would end up in a third-party
// log drain the moment one is configured, and no operational question needs
// them — lengths and counts answer "what happened" without carrying "what was
// said". redactContext below enforces that on the way through, so a careless
// call site can't leak it either.

// Alert sink
//
// This module is isomorphic: (app)/error.tsx reports client crashes through the same seam as every server route, so redaction and
// structure are defined in only one place. The webhook delivery must NOT come along, though: it needs Upstash Redis (mute window)
// and ALERT_WEBHOOK_URL, both useless in the browser. A static import here would pull @upstash/redis into a 71.7 KB client chunk
// that every visitor of the signed-in app loaded, just so a function exists there that, for lack of server env, is guaranteed to
// do nothing.
//
// Instead of breaking up the seam, the sink is registered: instrumentation.ts hooks it in on server start (Node runtime only), the
// browser never registers and gets a no-op. captureError remains the one place at which an error leaves the application.
type AlertLevel = "error" | "warning";
type AlertSink = (level: AlertLevel, event: string, context: LogContext) => void;

let alertSink: AlertSink | null = null;

/** Called by the server on boot (instrumentation.ts). Never by the client. */
export function registerAlertSink(sink: AlertSink): void {
  alertSink = sink;
}

/**
 * Words whose presence in a key name means the value is never safe to log.
 *
 * Matched per WORD, not against the whole key (see isForbidden). The list is
 * therefore singular-ish word stems as they appear inside compound names —
 * `accessToken`, `encrypted_key`, `clientSecret` all reduce to a word in here.
 */
const FORBIDDEN_WORDS = [
  "content",
  "messages",
  "prompt",
  "reply",
  "text",
  "apikey",
  "key",
  "token",
  "password",
  "secret",
  "authorization",
  "instructions",
  "idea",
  "cookie",
  "credential",
  "credentials",
  "jwt",
  "bearer",
  "signature",
  "email",
  "mail",
  "phone",
];

/**
 * Word pairs that are forbidden only together. The device sign-in's codes (api/cli) carry `code` in the name: `device_code` fetches
 * a session after approval, `user_code` is what the human confirms in the browser. `code` alone stays allowed, otherwise
 * `statusCode` and `error_code` would be unreadable.
 */
const FORBIDDEN_PHRASES: [string, string][] = [
  ["device", "code"],
  ["user", "code"],
];

const REDACTED = "[redacted]";

/**
 * Splits a key into its words: camelCase, snake_case and SCREAMING_CASE all
 * reduce to the same lowercase word list.
 *   accessToken   -> ["access", "token"]
 *   encrypted_key -> ["encrypted", "key"]
 *   API_KEY       -> ["api", "key"]
 */
function keyWords(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^a-zA-Z]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

/**
 * Trailing words that make a field a measurement of the thing rather than the
 * thing. `tokenCount` and `keyCount` are numbers by construction — exactly the
 * kind of operational metric this logging exists to carry — so redacting them
 * would only make cost and usage logs useless without protecting anything.
 */
const QUANTITY_SUFFIXES = ["count", "length", "size", "total", "bytes", "chars"];

/**
 * Word-level match, deliberately neither of the two obvious alternatives.
 *
 * Exact whole-key comparison (what this did before) only caught a key named
 * exactly `token` or `apiKey` — `accessToken`, `refresh_token`, `clientSecret`,
 * `userPassword`, `messageContent` and `encrypted_key` (a real column name in
 * user_api_keys) all passed straight through. That defeats the point of this
 * function, which exists precisely so a careless call site cannot leak.
 *
 * Plain substring matching over-corrects: `context` contains "text", so the
 * single most common operational field would be redacted into uselessness.
 *
 * Splitting on word boundaries catches every compound above while leaving
 * `context`, `latencyMs`, `projectId` and `messageCount` intact.
 */
function isForbidden(key: string): boolean {
  const words = keyWords(key);
  if (words.length === 0) return false;
  if (QUANTITY_SUFFIXES.includes(words[words.length - 1])) return false;
  if (words.some((word) => FORBIDDEN_WORDS.includes(word))) return true;
  return words.some((word, i) =>
    FORBIDDEN_PHRASES.some(([first, second]) => word === first && words[i + 1] === second)
  );
}

export type LogContext = Record<string, unknown>;

/**
 * Replaces anything sensitive with a marker rather than dropping the key, so a
 * leak shows up as an obvious `[redacted]` in the output instead of silently
 * looking like the field was never set. Recurses one level into plain objects;
 * arrays are reduced to their length, which is all a log line needs from them.
 */
export function redactContext(context: LogContext, depth = 0): LogContext {
  const safe: LogContext = {};
  for (const [key, value] of Object.entries(context)) {
    if (isForbidden(key)) {
      safe[key] = REDACTED;
      continue;
    }
    if (Array.isArray(value)) {
      safe[key] = { count: value.length };
      continue;
    }
    if (value && typeof value === "object" && depth < 2) {
      safe[key] = redactContext(value as LogContext, depth + 1);
      continue;
    }
    if (typeof value === "string" && value.length > 200) {
      // Long free text is content by any other name.
      safe[key] = `${value.slice(0, 40)}… (${value.length} Zeichen)`;
      continue;
    }
    safe[key] = value;
  }
  return safe;
}

type Level = "info" | "warn" | "error";

/** Writes the log line and returns the redacted context, so callers that also
 *  ship the event onward (dispatchAlert) reuse the same sanitized object rather
 *  than redacting twice or, worse, forwarding the raw one. */
function emit(level: Level, event: string, context: LogContext, trusted: LogContext = {}): LogContext {
  // `trusted` bypasses the truncation: only for values that demonstrably carry no user content.
  const safe = { ...redactContext(context), ...trusted };
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...safe,
  });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
  return safe;
}

/** A normal operational event worth counting (a chat turn, a tripped guard). */
export function logEvent(event: string, context: LogContext = {}): void {
  emit("info", event, context);
}

/**
 * Something went wrong but the request survived it.
 *
 * Also alerted on: every current caller is a degradation someone needs to know
 * about within minutes, not at the next log review — Redis unreachable, Upstash
 * missing in production, the daily spend budget exhausted (rate-limit.ts).
 */
export function logWarning(event: string, context: LogContext = {}): void {
  const safe = emit("warn", event, context);
  alertSink?.("warning", event, safe);
}

/** Message, kind and code of an error. */
type ErrorFacts = { message: string; type: string; code?: string };

/**
 * Also reads errors that are not an `Error`: Supabase delivers database errors as plain objects with `message`, `code`, `details`
 * and `hint`. `details` and `hint` stay out because `details` may name values from the affected row.
 */
function errorFacts(error: unknown): ErrorFacts {
  if (typeof error !== "object" || error === null) return { message: String(error), type: typeof error };
  const { message, name, code } = error as { message?: unknown; name?: unknown; code?: unknown };
  return {
    message: typeof message === "string" ? message : `object with keys: ${Object.keys(error).join(", ")}`,
    type: typeof name === "string" ? name : typeof error,
    code: typeof code === "string" || typeof code === "number" ? String(code) || undefined : undefined,
  };
}

/**
 * Only the call lines of a stack: file paths and function names. The message at the start is removed beforehand, it may be
 * multi-line and carry user content.
 */
function stackFrames(error: unknown): string | undefined {
  if (!(error instanceof Error) || !error.stack) return undefined;
  const frames = error.stack
    .replace(error.message, "")
    .split("\n")
    .filter((line) => /^\s+at |^\S*@\S+:\d+:\d+$/.test(line))
    .slice(0, 5)
    .map((line) => line.trim())
    .join(" | ");
  return frames ? frames.slice(0, 1000) : undefined;
}

/**
 * The single place an error leaves the application.
 *
 * Two sinks, both fed from the same redacted object: the structured stdout line
 * (for whatever drain the platform provides) and the alert webhook, when one is
 * configured (server/observability/alerting.ts, Security-Audit finding M-4). Until that webhook
 * existed this function only wrote to stdout, which on an unattended deployment
 * is indistinguishable from having no error reporting at all.
 *
 * Still the one seam: if a real APM SDK is ever chosen, it is wired in HERE and
 * nowhere else, because every call site already routes through this function.
 * Whatever gets wired in must keep the redaction above — an SDK's default
 * behaviour of attaching request bodies would put user prompts into a
 * third-party service.
 */
export function captureError(event: string, error: unknown, context: LogContext = {}): void {
  const facts = errorFacts(error);
  const cause = error instanceof Error && error.cause !== undefined ? errorFacts(error.cause) : undefined;
  const safe = emit(
    "error",
    event,
    {
      ...context,
      error: facts.message,
      errorType: facts.type,
      errorCode: facts.code,
      cause: cause?.message,
      causeCode: cause?.code,
    },
    { stack: stackFrames(error) }
  );
  // No await: callers hang on request paths, alerting is best-effort. In the browser the sink is never registered, there the error
  // ends in the structured console line above, without the Redis client in the bundle.
  alertSink?.("error", event, safe);
}
