import { afterEach, describe, expect, it, vi } from "vitest";
import {
  captureError,
  logEvent,
  logWarning,
  redactContext,
  registerAlertSink,
} from "@/shared/lib/observability";

// QA finding C-7. The privacy half matters as much as the telemetry half: the
// moment a log drain is configured, everything these functions emit leaves the
// machine, and the most sensitive thing this product touches is exactly what a
// careless call site would attach — the user's prompt and the model's reply.

describe("redactContext", () => {
  it("redacts message content rather than dropping the key", () => {
    const safe = redactContext({ content: "meine geheime Produktidee" });
    expect(safe.content).toBe("[redacted]");
  });

  it.each(["content", "messages", "prompt", "reply", "text", "instructions", "idea"])(
    "redacts %s, the fields that carry what was actually said",
    (key) => {
      expect(redactContext({ [key]: "…" })[key]).toBe("[redacted]");
    }
  );

  it.each(["email", "userEmail", "user_email", "mail", "phone", "phoneNumber"])(
    "redacts %s, personal data has no place in a log line",
    (key) => {
      expect(redactContext({ [key]: "kaeufer@example.test" })[key]).toBe("[redacted]");
    }
  );

  it.each(["apiKey", "api_key", "token", "password", "secret", "authorization"])(
    "redacts %s, so a credential never reaches a log drain",
    (key) => {
      expect(redactContext({ [key]: "sk-live-123" })[key]).toBe("[redacted]");
    }
  );

  // The whole-key comparison this replaced matched only the bare names above.
  // Every one of these carries a credential or user content and passed straight
  // through — `encrypted_key` is a real column name in user_api_keys.
  it.each([
    "encrypted_key",
    "accessToken",
    "refresh_token",
    "clientSecret",
    "userPassword",
    "promptText",
    "messageContent",
    "API_KEY",
    "sessionCookie",
    "webhookSignature",
  ])("redacts the compound key %s", (key) => {
    expect(redactContext({ [key]: "sk-live-123" })[key]).toBe("[redacted]");
  });

  // Over-redaction is the other failure mode: a plain substring match would
  // catch `context` (it contains "text") and gut the most common log field.
  it.each(["context", "latencyMs", "projectId", "messageCount", "keyCount", "tokenCount"])(
    "keeps the operational field %s",
    (key) => {
      expect(redactContext({ [key]: "value" })[key]).toBe("value");
    }
  );

  // Die Codes der Geräte-Anmeldung: der Geräte-Code holt eine Sitzung ab, der Nutzer-Code wird im Browser
  // bestätigt. Beide dürfen in keiner Schreibweise im Log landen, `code` allein bleibt lesbar.
  it.each(["device_code", "deviceCode", "DEVICE_CODE", "user_code", "userCode", "device_code_hash"])(
    "redacts the device-login code %s",
    (key) => {
      expect(redactContext({ [key]: "BCDF-GHJK" })[key]).toBe("[redacted]");
    }
  );

  it.each(["statusCode", "error_code", "code", "userId", "deviceCodeCount", "userCodeLength"])(
    "keeps %s readable",
    (key) => {
      expect(redactContext({ [key]: "value" })[key]).toBe("value");
    }
  );

  it("keeps the operational fields that make a log line useful", () => {
    const safe = redactContext({
      userId: "user-1",
      latencyMs: 1234,
      provider: "zai",
      byok: false,
    });
    expect(safe).toEqual({ userId: "user-1", latencyMs: 1234, provider: "zai", byok: false });
  });

  it("reduces an array to its length instead of logging its entries", () => {
    expect(redactContext({ items: ["a", "b", "c"] }).items).toEqual({ count: 3 });
  });

  it("truncates long free text, which is content by another name", () => {
    const safe = redactContext({ note: "x".repeat(500) });
    expect(safe.note).toContain("500 Zeichen");
    expect(String(safe.note).length).toBeLessThan(100);
  });

  it("recurses into nested objects", () => {
    const safe = redactContext({ request: { prompt: "geheim", turns: 3 } });
    expect(safe.request).toEqual({ prompt: "[redacted]", turns: 3 });
  });
});

describe("emitters", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes one JSON line carrying level, event and timestamp", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    logEvent("chat.turn", { latencyMs: 42 });

    const parsed = JSON.parse(log.mock.calls[0][0] as string);
    expect(parsed).toMatchObject({ level: "info", event: "chat.turn", latencyMs: 42 });
    expect(typeof parsed.ts).toBe("string");
  });

  it("routes warnings to console.warn", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    logWarning("spend_guard.budget_exhausted", { used: 1001 });
    expect(JSON.parse(warn.mock.calls[0][0] as string).level).toBe("warn");
  });

  it("redacts on the way out, not only when the caller remembers to", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    logEvent("chat.turn", { content: "die eigentliche Nachricht" });
    expect(JSON.parse(log.mock.calls[0][0] as string).content).toBe("[redacted]");
  });
});

describe("captureError", () => {
  afterEach(() => vi.restoreAllMocks());

  it("records the message and type without the surrounding context leaking", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    captureError("chat.turn_failed", new TypeError("boom"), { userId: "user-1", prompt: "geheim" });

    const parsed = JSON.parse(error.mock.calls[0][0] as string);
    expect(parsed).toMatchObject({
      level: "error",
      event: "chat.turn_failed",
      error: "boom",
      errorType: "TypeError",
      userId: "user-1",
      prompt: "[redacted]",
    });
  });

  it("keeps a bounded stack, which is file paths rather than user data", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    captureError("chat.turn_failed", new Error("boom"));

    const parsed = JSON.parse(error.mock.calls[0][0] as string);
    expect(parsed.stack).toMatch(/^at .*observability\.test/);
    expect(parsed.stack.split(" | ").length).toBeLessThanOrEqual(5);
    // Länger als die Kürzungsgrenze für freien Text und trotzdem ganz.
    expect(parsed.stack).not.toContain("Zeichen)");
  });

  it("keeps the message out of the stack, even when it spans several lines", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    captureError("chat.turn_failed", new Error("erste Zeile\n    at meine geheime Idee"));

    expect(JSON.parse(error.mock.calls[0][0] as string).stack).not.toContain("geheime");
  });

  it("reads a database error object, but not the row values in its details", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    captureError("sidebar.chats_read_failed", {
      message: "permission denied for table conversations",
      code: "42501",
      details: "Key (title)=(Geheimplan) already exists.",
      hint: "",
    });

    const line = error.mock.calls[0][0] as string;
    expect(JSON.parse(line)).toMatchObject({
      error: "permission denied for table conversations",
      errorType: "object",
      errorCode: "42501",
    });
    expect(line).not.toContain("Geheimplan");
  });

  it("says why, when an error carries a cause", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const cause = { message: "connection timed out", code: "57014" };
    captureError("chat.read_failed", new Error("database read failed: projects", { cause }));

    expect(JSON.parse(error.mock.calls[0][0] as string)).toMatchObject({
      error: "database read failed: projects",
      cause: "connection timed out",
      causeCode: "57014",
    });
  });

  it("names the keys of an object without a message instead of printing [object Object]", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    captureError("chat.turn_failed", { status: 500, body: "Geheimplan" });

    expect(JSON.parse(error.mock.calls[0][0] as string).error).toBe("object with keys: status, body");
  });

  it("survives a non-Error being thrown", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    captureError("chat.turn_failed", "irgendwas");

    const parsed = JSON.parse(error.mock.calls[0][0] as string);
    expect(parsed).toMatchObject({ error: "irgendwas", errorType: "string" });
  });
});

describe("Alert-Sink", () => {
  // Der Sink wird beim Serverstart registriert (instrumentation.ts) und ist im
  // Browser absichtlich nie gesetzt: sein Versand braucht Upstash Redis und
  // ALERT_WEBHOOK_URL. Ohne diese Trennung landete @upstash/redis im
  // Client-Build, weil (app)/error.tsx dieselbe captureError-Naht benutzt.
  afterEach(() => registerAlertSink(() => {}));

  it("meldet Fehler an den registrierten Sink, mit redigiertem Kontext", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const sink = vi.fn();
    registerAlertSink(sink);

    captureError("chat.turn_failed", new Error("boom"), { prompt: "geheim", userId: "u1" });

    expect(sink).toHaveBeenCalledTimes(1);
    const [level, event, context] = sink.mock.calls[0];
    expect(level).toBe("error");
    expect(event).toBe("chat.turn_failed");
    expect(context.userId).toBe("u1");
    // Der Sink bekommt dasselbe redigierte Objekt wie die Logzeile, nie das rohe.
    expect(context.prompt).toBe("[redacted]");
  });

  it("meldet Warnungen als 'warning'", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const sink = vi.fn();
    registerAlertSink(sink);

    logWarning("ratelimit.redis_unreachable");

    expect(sink).toHaveBeenCalledWith("warning", "ratelimit.redis_unreachable", expect.anything());
  });
});
