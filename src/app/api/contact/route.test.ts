import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

// The property that counts here: no mail goes out before rate limit, schema, decoy field and human check are through, and the
// daily limit protects the shared Resend access (the auth mails hang on it).

const rateLimit = vi.fn();
const verifyTurnstileToken = vi.fn();
const sendMail = vi.fn();
const mailConfigured = vi.fn();
const logWarning = vi.fn();

vi.mock("@/server/security/rate-limit", () => ({
  rateLimit: (...a: unknown[]) => rateLimit(...a),
  rateLimitKey: (_req: Request, scope: string) => `${scope}:ip:203.0.113.7`,
  clientIp: () => "203.0.113.7",
}));

vi.mock("@/server/security/turnstile", () => ({
  verifyTurnstileToken: (...a: unknown[]) => verifyTurnstileToken(...a),
  MAX_TURNSTILE_TOKEN_CHARS: 4096,
}));

vi.mock("@/server/mail/resend", () => ({
  mailConfigured: () => mailConfigured(),
  sendMail: (...a: unknown[]) => sendMail(...a),
}));

vi.mock("@/shared/lib/observability", () => ({
  logWarning: (...a: unknown[]) => logWarning(...a),
  captureError: vi.fn(),
}));

function req(body: unknown) {
  return new Request("https://promptprinter.app/api/contact", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const valid = {
  name: "Mira",
  email: "mira@example.com",
  topic: "bug",
  message: "The reply gets stuck when I send a message, since last night.",
  turnstileToken: "token-abc",
};

const open = { allowed: true, remaining: 4, resetAt: Date.now() + 1000 };

describe("POST /api/contact", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rateLimit.mockResolvedValue(open);
    verifyTurnstileToken.mockResolvedValue({ ok: true, skipped: false });
    mailConfigured.mockReturnValue(true);
    sendMail.mockResolvedValue({ ok: true });
  });

  it("sendet die Nachricht an den Betreiber und antwortet ok", async () => {
    const res = await POST(req(valid));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0][0] as { to: string; replyTo: string; subject: string; text: string };
    expect(mail.to).toBe("kasumbajrami7@gmail.com");
    expect(mail.replyTo).toBe("mira@example.com");
    expect(mail.subject).toBe("Contact: Something is broken");
    expect(mail.text).toContain("Mira <mira@example.com>");
    expect(mail.text).toContain("The reply gets stuck when I send a message");
  });

  it("reicht dem Prüfdienst Token und Adresse des Absenders", async () => {
    await POST(req(valid));
    expect(verifyTurnstileToken).toHaveBeenCalledWith("token-abc", "203.0.113.7");
  });

  it("schreibt weder die Adresse noch den Text ins Log, wenn die Prüfung scheitert", async () => {
    verifyTurnstileToken.mockResolvedValue({ ok: false, reason: "timeout-or-duplicate" });
    await POST(req(valid));
    const logged = JSON.stringify(logWarning.mock.calls);
    expect(logged).not.toContain("mira@example.com");
    expect(logged).not.toContain("The reply gets stuck");
  });

  describe("was vor dem Versand durch sein muss", () => {
    it("Mensch-Prüfung fehlgeschlagen: 403, keine Mail", async () => {
      verifyTurnstileToken.mockResolvedValue({ ok: false, reason: "invalid-input-response" });
      const res = await POST(req(valid));
      expect(res.status).toBe(403);
      expect((await res.json()).kind).toBe("captcha");
      expect(sendMail).not.toHaveBeenCalled();
    });

    it("Ratenlimit pro Adresse erreicht: 429, nichts wird gelesen, keine Mail", async () => {
      rateLimit.mockResolvedValue({ allowed: false, remaining: 0, resetAt: Date.now() + 5000 });
      const res = await POST(req(valid));
      expect(res.status).toBe(429);
      expect(verifyTurnstileToken).not.toHaveBeenCalled();
      expect(sendMail).not.toHaveBeenCalled();
    });

    it("Tageslimit erreicht: 503 mit der Adresse als Ausweg, keine Mail", async () => {
      rateLimit.mockImplementation(async (key: string) =>
        key === "contact:all" ? { allowed: false, remaining: 0, resetAt: Date.now() + 5000 } : open
      );
      const res = await POST(req(valid));
      expect(res.status).toBe(503);
      expect((await res.json()).detail).toContain("kasumbajrami7@gmail.com");
      expect(sendMail).not.toHaveBeenCalled();
    });

    it("Tageslimit und Adress-Limit sind getrennte Zähler", async () => {
      await POST(req(valid));
      const keys = rateLimit.mock.calls.map((c) => c[0]);
      expect(keys).toEqual(["contact:ip:203.0.113.7", "contact:all"]);
    });

    it("kein Resend-Schlüssel gesetzt: 503, keine Mail, kein stiller Erfolg", async () => {
      mailConfigured.mockReturnValue(false);
      const res = await POST(req(valid));
      expect(res.status).toBe(503);
      expect(sendMail).not.toHaveBeenCalled();
    });

    it("Köderfeld gefüllt: antwortet wie ein Erfolg, sendet aber nichts und fragt den Prüfdienst nicht", async () => {
      const res = await POST(req({ ...valid, website: "https://spam.example" }));
      expect(res.status).toBe(200);
      expect(sendMail).not.toHaveBeenCalled();
      expect(verifyTurnstileToken).not.toHaveBeenCalled();
    });
  });

  describe("Eingabe", () => {
    it.each([
      ["ungültige E-Mail", { ...valid, email: "keine-adresse" }],
      ["zu kurze Nachricht", { ...valid, message: "Hi" }],
      ["zu lange Nachricht", { ...valid, message: "x".repeat(4001) }],
      ["unbekanntes Thema", { ...valid, topic: "advertising" }],
      ["fehlende Nachricht", { email: valid.email, topic: "question" }],
    ])("%s: 400, keine Mail", async (_label, body) => {
      const res = await POST(req(body));
      expect(res.status).toBe(400);
      expect(sendMail).not.toHaveBeenCalled();
    });

    it("kein JSON: 400", async () => {
      const res = await POST(req("{kaputt"));
      expect(res.status).toBe(400);
    });

    it("zu grosser Körper: 413", async () => {
      const res = await POST(req(JSON.stringify({ ...valid, message: "x".repeat(40_000) })));
      expect(res.status).toBe(413);
      expect(sendMail).not.toHaveBeenCalled();
    });

    it("ohne Namen steht nur die Adresse als Absender in der Mail", async () => {
      await POST(req({ ...valid, name: "" }));
      const mail = sendMail.mock.calls[0][0] as { text: string };
      expect(mail.text).toContain("From: mira@example.com\n");
    });
  });

  describe("Meldung rechtswidriger Inhalte (Digital Services Act, Art. 16)", () => {
    const report = { ...valid, topic: "report", message: "The page xyz shows an illegal text about me." };

    it("bestätigt den Eingang per Mail an den Absender, ohne seine Nachricht zu wiederholen", async () => {
      const res = await POST(req(report));

      expect(res.status).toBe(200);
      expect(sendMail).toHaveBeenCalledTimes(2);
      const ack = sendMail.mock.calls[1][0] as { to: string; subject: string; text: string; replyTo?: string };
      expect(ack.to).toBe("mira@example.com");
      expect(ack.subject).toBe("Your report has been received");
      expect(ack.text).not.toContain("illegal text about me");
      expect(ack.replyTo).toBeUndefined();
    });

    it("die Meldung selbst geht zuerst an den Betreiber", async () => {
      await POST(req(report));
      const first = sendMail.mock.calls[0][0] as { to: string; subject: string };
      expect(first.to).toBe("kasumbajrami7@gmail.com");
      expect(first.subject).toBe("Contact: Report illegal content");
    });

    it.each(["bug", "question", "idea", "data"])("schickt bei %s keine Bestätigung an eine eingetippte Adresse", async (topic) => {
      await POST(req({ ...valid, topic }));
      expect(sendMail).toHaveBeenCalledTimes(1);
    });

    it("scheitert die Bestätigung, ist die Meldung trotzdem angekommen: 200 und ein Logeintrag", async () => {
      sendMail.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, reason: "rejected" });

      const res = await POST(req(report));

      expect(res.status).toBe(200);
      expect(logWarning).toHaveBeenCalledWith("contact.ack_failed", { reason: "rejected" });
    });

    it("kam die Meldung selbst nicht an, geht auch keine Bestätigung raus", async () => {
      sendMail.mockResolvedValueOnce({ ok: false, reason: "unreachable" });

      const res = await POST(req(report));

      expect(res.status).toBe(502);
      expect(sendMail).toHaveBeenCalledTimes(1);
    });
  });

  it("Versand abgelehnt oder nicht erreichbar: 502 mit der Adresse als Ausweg", async () => {
    sendMail.mockResolvedValue({ ok: false, reason: "rejected" });
    const res = await POST(req(valid));
    expect(res.status).toBe(502);
    expect((await res.json()).detail).toContain("kasumbajrami7@gmail.com");
  });
});
