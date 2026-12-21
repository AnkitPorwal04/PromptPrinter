import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { postAuthAction } from "@/shared/lib/auth-client";

// What counts as success (#484): only the route's JSON answer with `ok: true`. A Wi-Fi's sign-in page or a proxy also answer with
// 200, but with an HTML page; nobody is signed in then.

const fetchMock = vi.fn();
const json = (body: unknown, status = 200, type = "application/json") =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": type } });

const signIn = { action: "sign-in", email: "anna@example.test", password: "test-passwort" } as const;
const UNKNOWN = { ok: false, message: "Unknown error. Please try again.", captchaFailed: false };

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("postAuthAction", () => {
  it("schickt Aktion, Angaben und Token als JSON an /api/auth", async () => {
    fetchMock.mockResolvedValue(json({ ok: true }));
    await postAuthAction(signIn, "token-1");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/auth");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ ...signIn, turnstileToken: "token-1" });
  });

  it.each([
    ["ok", { ok: true }, { ok: true, session: true, mfaRequired: false }],
    ["ok mit zweitem Faktor", { ok: true, mfaRequired: true }, { ok: true, session: true, mfaRequired: true }],
    ["ok ohne Sitzung (Bestätigungsmail)", { ok: true, session: false }, { ok: true, session: false, mfaRequired: false }],
  ])("meldet Erfolg auf die JSON-Antwort der Route: %s", async (_case, body, result) => {
    fetchMock.mockResolvedValue(json(body));
    await expect(postAuthAction(signIn, null)).resolves.toEqual(result);
  });

  it.each([
    [
      "200 mit einer HTML-Seite",
      () => new Response("<!doctype html><title>Wi-Fi</title>", { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }),
    ],
    ["200 mit JSON ohne ok: true", () => json({ session: true })],
    ["200 mit ok: true, aber nicht als JSON gekennzeichnet", () => json({ ok: true }, 200, "text/plain")],
    ["204 ohne Rumpf", () => new Response(null, { status: 204 })],
  ])("wertet %s als Fehlschlag mit der Meldung des Formulars", async (_case, answer) => {
    fetchMock.mockResolvedValue(answer());
    await expect(postAuthAction(signIn, null)).resolves.toEqual(UNKNOWN);
  });

  it("gibt die Meldung einer Absage weiter und erkennt die abgelehnte Mensch-Prüfung", async () => {
    const detail = "The human check failed. Please reload the page and try again.";
    fetchMock.mockResolvedValue(json({ detail, kind: "captcha" }, 403, "application/problem+json"));
    await expect(postAuthAction(signIn, "token-1")).resolves.toEqual({ ok: false, message: detail, captchaFailed: true });
  });

  it("nimmt bei einer Fehlerseite ohne JSON die Meldung des Formulars", async () => {
    fetchMock.mockResolvedValue(new Response("<html>Gateway Timeout</html>", { status: 504, headers: { "content-type": "text/html" } }));
    await expect(postAuthAction(signIn, null)).resolves.toEqual(UNKNOWN);
  });

  it("meldet ohne Verbindung, dass der Server nicht erreichbar ist", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(postAuthAction(signIn, null)).resolves.toEqual({
      ok: false,
      message: "Can't reach the server. Please check your connection and try again.",
      captchaFailed: false,
    });
  });
});
