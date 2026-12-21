import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiKeys } from "./api-keys";

const refresh = vi.fn();
const toast = vi.fn();
const fetchMock = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/shared/ui/toast", () => ({ useToast: () => ({ toast }) }));

function jsonResponse(body: unknown, status = 200) {
  const type = status < 400 ? "application/json" : "application/problem+json";
  return { ok: status < 400, status, headers: new Headers({ "content-type": type }), json: async () => body } as Response;
}

// No provider dropdown, only one field: the provider is recognised on the server from the key format, the UI shows only a live
// preview but never demands an explicit choice.
describe("ApiKeys", () => {
  beforeEach(() => {
    refresh.mockReset();
    toast.mockReset();
    fetchMock.mockReset().mockResolvedValue(jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
  });

  // Whoever has no key yet finds the way to a free one here. Only as long as nothing is connected, afterwards it would be noise.
  it("zeigt die Anleitung zu einem kostenlosen Key, solange nichts verbunden ist", () => {
    render(<ApiKeys configured={[]} active={null} customProvider={null} />);
    expect(screen.getByText("Noch keinen Key? So bekommst du einen kostenlosen")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Google AI Studio öffnen/ })).toHaveAttribute(
      "href",
      "https://aistudio.google.com/apikey"
    );
  });

  it("blendet die Anleitung aus, sobald ein Key verbunden ist", () => {
    render(<ApiKeys configured={["gemini"]} active="gemini" customProvider={null} />);
    expect(
      screen.queryByText("Noch keinen Key? So bekommst du einen kostenlosen")
    ).not.toBeInTheDocument();
  });

  it("fragt nicht nach dem Anbieter — es gibt ein einziges Eingabefeld", () => {
    render(<ApiKeys configured={[]} active={null} customProvider={null} />);
    expect(screen.getByPlaceholderText(/API-Key einfügen/)).toBeInTheDocument();
    expect(screen.queryByText("Anthropic")).not.toBeInTheDocument();
    expect(screen.queryByText("OpenAI")).not.toBeInTheDocument();
  });

  it("zeigt beim Tippen eine Live-Erkennung des Anbieters, ohne selbst zu entscheiden", async () => {
    render(<ApiKeys configured={[]} active={null} customProvider={null} />);
    const user = userEvent.setup();

    await user.type(screen.getByPlaceholderText(/API-Key einfügen/), "sk-ant-abcdef");

    expect(await screen.findByText(/Erkannt: Anthropic/)).toBeInTheDocument();
  });

  it("sendet nur den Key, ohne Anbieter-Feld, an den Server", async () => {
    render(<ApiKeys configured={[]} active={null} customProvider={null} />);
    const user = userEvent.setup();

    await user.type(screen.getByPlaceholderText(/API-Key einfügen/), "sk-ant-abcdef");
    await user.click(screen.getByRole("button", { name: "Key hinzufügen" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init.body as string)).toEqual({ apiKey: "sk-ant-abcdef" });
    expect(refresh).toHaveBeenCalled();
  });

  it("weist bei einem nicht erkennbaren Key darauf hin und oeffnet das erweiterte Formular", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        { detail: "Konnte den Anbieter nicht erkennen.", kind: "unknownProvider" },
        400
      )
    );
    render(<ApiKeys configured={[]} active={null} customProvider={null} />);
    const user = userEvent.setup();

    await user.type(screen.getByPlaceholderText(/API-Key einfügen/), "glm-abcdef");
    await user.click(screen.getByRole("button", { name: "Key hinzufügen" }));

    await waitFor(() =>
      expect(screen.getByPlaceholderText("Name (z. B. Z.ai)")).toBeInTheDocument()
    );
  });

  it("zeigt nur Zeilen fuer tatsaechlich verbundene Anbieter, keine leeren Slots", () => {
    render(<ApiKeys configured={["anthropic"]} active="anthropic" customProvider={null} />);
    expect(screen.getByText("Anthropic")).toBeInTheDocument();
    expect(screen.queryByText("OpenAI")).not.toBeInTheDocument();
    expect(screen.queryByText("Google")).not.toBeInTheDocument();
  });

  it("markiert den aktiven Anbieter und bietet fuer weitere ein Aktivieren an", () => {
    render(
      <ApiKeys configured={["anthropic", "openai"]} active="anthropic" customProvider={null} />
    );
    expect(screen.getByText("Aktiv")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aktivieren" })).toBeInTheDocument();
  });

  it("entfernt einen verbundenen Anbieter nach der Rückfrage", async () => {
    render(<ApiKeys configured={["anthropic"]} active="anthropic" customProvider={null} />);
    const user = userEvent.setup();

    await user.click(screen.getByTestId("remove-anthropic"));
    await user.click(await screen.findByRole("button", { name: "Key entfernen" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("provider=anthropic");
    expect(init.method).toBe("DELETE");
  });

  it("zeigt einen bereits verbundenen Custom-Anbieter, ohne den Anderer-Anbieter-Link", () => {
    render(
      <ApiKeys
        configured={["custom"]}
        active="custom"
        customProvider={{ label: "Z.ai", baseUrl: "https://api.z.ai", model: "glm-4.6" }}
      />
    );
    expect(screen.getByText("Z.ai")).toBeInTheDocument();
    expect(screen.queryByText(/Anderer Anbieter/)).not.toBeInTheDocument();
  });

  const html = (status: number) => () =>
    Promise.resolve(new Response("<!DOCTYPE html>", { status, headers: { "content-type": "text/html" } }));

  it.each([
    ["ein 504 mit HTML-Seite", html(504), "Key konnte nicht gespeichert werden."],
    ["ein 200 mit HTML-Seite", html(200), "Key konnte nicht gespeichert werden."],
    ["kein Netz", () => Promise.reject(new TypeError("Failed to fetch")), "Netzwerkfehler, bitte versuch es erneut."],
  ])("eigener Endpunkt: bei %s steht im Toast ein Satz aus dem Wörterbuch, das Formular bleibt", async (_name, answer, text) => {
    fetchMock.mockImplementation(answer);
    render(<ApiKeys configured={[]} active={null} customProvider={null} />);
    const user = userEvent.setup();
    const fill = async (field: HTMLElement, value: string) => {
      await user.click(field);
      await user.paste(value);
    };

    await user.click(screen.getByText(/Anderer Anbieter/));
    await fill(screen.getByPlaceholderText("Name (z. B. Z.ai)"), "Z.ai");
    await fill(screen.getByPlaceholderText("Modell (z. B. glm-4.6)"), "glm-4.6");
    await fill(screen.getByPlaceholderText(/API-Endpoint/), "https://api.z.ai/v4");
    await fill(screen.getByPlaceholderText("API-Key"), "custom-key");
    await user.click(screen.getByRole("button", { name: "Speichern" }));

    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledWith({ title: "Konnte nicht gespeichert werden", description: text, variant: "error" });
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText("API-Key")).toHaveValue("custom-key");
  });

  it("oeffnet das erweiterte Formular ueber den Anderer-Anbieter-Link und speichert vier Felder", async () => {
    render(<ApiKeys configured={[]} active={null} customProvider={null} />);
    const user = userEvent.setup();

    // Typing isn't the subject of this test, the four fields are pasted. 67 single keystrokes in jsdom took a good 5 s in the full run
    // under load and tore the time limit (#145).
    const fill = async (field: HTMLElement, text: string) => {
      await user.click(field);
      await user.paste(text);
    };

    await user.click(screen.getByText(/Anderer Anbieter/));
    await fill(screen.getByPlaceholderText("Name (z. B. Z.ai)"), "Z.ai");
    await fill(screen.getByPlaceholderText("Modell (z. B. glm-4.6)"), "glm-4.6");
    await fill(
      screen.getByPlaceholderText(/API-Endpoint/),
      "https://api.z.ai/api/paas/v4/chat/completions"
    );
    await fill(screen.getByPlaceholderText("API-Key"), "custom-key");
    await user.click(screen.getByRole("button", { name: "Speichern" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init.body as string)).toEqual({
      provider: "custom",
      label: "Z.ai",
      baseUrl: "https://api.z.ai/api/paas/v4/chat/completions",
      model: "glm-4.6",
      apiKey: "custom-key",
    });
  });
});
