import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

// The verification service is replaced: the widget reports a token at once as soon as a key is "set". That way both cases can be
// checked, with and without captcha.
const widget = vi.hoisted(() => ({ siteKey: undefined as string | undefined, autoToken: true }));

vi.mock("@/shared/ui/turnstile-widget", async () => {
  const React = await import("react");
  return {
    get TURNSTILE_SITE_KEY() {
      return widget.siteKey;
    },
    TurnstileWidget: ({ onToken }: { onToken: (t: string | null) => void }) => {
      React.useEffect(() => {
        if (widget.siteKey && widget.autoToken) onToken("token-xyz");
      }, [onToken]);
      return null;
    },
  };
});

import { CAPTCHA_MISSING_MESSAGE } from "@/shared/ui/use-turnstile";
import { LEGAL } from "@/shared/lib/legal";
import { ContactForm } from "./contact-form";

const fetchMock = vi.fn();
// How the route answers: success as JSON, a rejection as problem+json.
const reply = (body: unknown, status = 200, type = "application/json") =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": type } });

function fill({ email = "mira@example.com", message = "How many free prompts do I get?" } = {}) {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Your message"), { target: { value: message } });
}

function submit() {
  fireEvent.click(screen.getByRole("button", { name: /Send message/ }));
}

describe("ContactForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    widget.siteKey = undefined;
    widget.autoToken = true;
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValue(reply({ ok: true }));
  });

  it("schickt Angaben, Thema und Token an /api/contact und zeigt danach die Bestätigung", async () => {
    widget.siteKey = "site-key";
    render(<ContactForm />);
    fireEvent.change(screen.getByLabelText("Name (optional)"), { target: { value: "Mira" } });
    fireEvent.change(screen.getByLabelText("What is it about?"), { target: { value: "bug" } });
    fill();
    submit();

    await waitFor(() => expect(screen.getByText("Received, thank you.")).toBeTruthy());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/contact");
    expect(JSON.parse(init.body as string)).toMatchObject({
      name: "Mira",
      email: "mira@example.com",
      topic: "bug",
      message: "How many free prompts do I get?",
      turnstileToken: "token-xyz",
    });
  });

  it("ohne gesetzten Captcha-Schlüssel (lokal) sendet es ohne Token", async () => {
    render(<ContactForm />);
    fill();
    submit();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string).turnstileToken).toBeUndefined();
  });

  it("prüft die Adresse vor dem Senden und nennt den Grund", () => {
    render(<ContactForm />);
    fill({ email: "keine-adresse" });
    submit();
    expect(screen.getByRole("alert").textContent).toContain("valid email address");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("prüft die Länge der Nachricht vor dem Senden", () => {
    render(<ContactForm />);
    fill({ message: "Hi" });
    submit();
    expect(screen.getByRole("alert").textContent).toContain("at least 10");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("verlangt die Mensch-Prüfung, solange bei gesetztem Schlüssel noch kein Token da ist", () => {
    widget.siteKey = "site-key";
    widget.autoToken = false;
    render(<ContactForm />);
    fill();
    submit();
    expect(screen.getByRole("alert").textContent).toBe(CAPTCHA_MISSING_MESSAGE);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("zeigt die Meldung des Servers samt Adresse und bleibt im Formular", async () => {
    widget.siteKey = "site-key";
    const detail = "The form isn't available right now. Please write to me directly at kasumbajrami7@gmail.com.";
    fetchMock.mockResolvedValue(reply({ detail }, 503, "application/problem+json"));
    render(<ContactForm />);
    fill();
    submit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(detail));
    expect(screen.queryByText("Received, thank you.")).toBeNull();
  });

  // Only what the route confirms as JSON with `ok: true` counts as sent (#484). A Wi-Fi's sign-in page or a proxy also answers with
  // 200, but with an HTML page.
  it.each([
    [
      "200 mit einer HTML-Seite",
      () => new Response("<!doctype html><title>Wi-Fi</title>", { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }),
    ],
    ["200 mit JSON ohne ok: true", () => reply({})],
    ["200 mit ok: true, aber nicht als JSON gekennzeichnet", () => reply({ ok: true }, 200, "text/plain")],
  ])("zeigt bei %s den Fehler statt der Bestätigung", async (_case, answer) => {
    fetchMock.mockResolvedValue(answer());
    render(<ContactForm />);
    fill();
    submit();
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(`That didn't work. Please write to me directly at ${LEGAL.email}.`)
    );
    expect(screen.queryByText("Received, thank you.")).toBeNull();
  });

  it("nennt bei fehlender Verbindung die Adresse als Ausweg", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<ContactForm />);
    fill();
    submit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("kasumbajrami7@gmail.com"));
  });

  it("sendet das Köderfeld unverändert mit, wenn es gefüllt wurde (die Route entscheidet)", async () => {
    render(<ContactForm />);
    fill();
    const trap = document.querySelector<HTMLInputElement>('input[name="website"]')!;
    expect(trap.tabIndex).toBe(-1);
    expect(trap.closest('[aria-hidden="true"]')).not.toBeNull();
    fireEvent.change(trap, { target: { value: "https://spam.example" } });
    submit();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string).website).toBe("https://spam.example");
  });

  it("zeigt den Hinweis für eine Meldung rechtswidriger Inhalte nur bei diesem Thema", () => {
    render(<ContactForm />);
    expect(screen.queryByText("What a report should include")).toBeNull();

    fireEvent.change(screen.getByLabelText("What is it about?"), { target: { value: "report" } });

    expect(screen.getByText("What a report should include")).toBeTruthy();
    expect(screen.getByText(/in good faith/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "acceptable use policy" }).getAttribute("href")).toBe("/acceptable-use");

    fireEvent.change(screen.getByLabelText("What is it about?"), { target: { value: "question" } });
    expect(screen.queryByText("What a report should include")).toBeNull();
  });

  it("schickt das Thema report an die Route", async () => {
    render(<ContactForm />);
    fireEvent.change(screen.getByLabelText("What is it about?"), { target: { value: "report" } });
    fill();
    submit();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string).topic).toBe("report");
  });

  it("verlinkt die Datenschutzerklärung", () => {
    render(<ContactForm />);
    expect(screen.getByRole("link", { name: "privacy policy" }).getAttribute("href")).toBe("/privacy");
  });
});
