import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Chat } from "./chat";
import { MAX_TRANSCRIPT_MESSAGES } from "@/shared/lib/chat-limits";

// The state machine of a chat turn in <Chat>: send, abort, error, retry, regenerate, edit. chat.test.tsx covers most of it through
// the interface. This file holds what was missing there and what could easily be lost silently when splitting chat.tsx into hooks
// and sub-components: abort on leaving, what goes over the wire, the state AFTER a failed regenerate or edit, and that nothing busy
// can be rewritten.

const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));
// Under a finished prompt stands the save button; its ToastProvider sits in the (app) layout, not in the test.
vi.mock("@/shared/ui/toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

const frame = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const encoder = new TextEncoder();

/** A stream that closes at once after the given frames. */
function streamOf(frames: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const f of frames) controller.enqueue(encoder.encode(f));
      controller.close();
    },
  });
}
function okFetch(deltas: string[], done: Record<string, unknown> = {}) {
  return vi.fn().mockResolvedValue({
    ok: true,
    body: streamOf([...deltas.map((text) => frame("delta", { text })), frame("done", done)]),
    json: async () => ({}),
  });
}
/** A stream that stays open until the test closes it (a turn "in the air"). */
function hangingFetch() {
  const handle: { controller?: ReadableStreamDefaultController<Uint8Array>; signal?: AbortSignal } = {};
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (handle.controller = c) });
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    handle.signal = init.signal as AbortSignal;
    return { ok: true, body, json: async () => ({}) };
  });
  return { fetchMock, handle };
}
const sentBody = (call = 0) => JSON.parse((fetch as ReturnType<typeof vi.fn>).mock.calls[call][1].body);

const U1 = "11111111-1111-4111-8111-111111111111";
const A1 = "22222222-2222-4222-8222-222222222222";
const U2 = "33333333-3333-4333-8333-333333333333";
const A2 = "44444444-4444-4444-8444-444444444444";
const thread = [
  { id: U1, role: "user" as const, content: "Erste Frage" },
  { id: A1, role: "assistant" as const, content: "Erste Antwort" },
  { id: U2, role: "user" as const, content: "Zweite Frage" },
  { id: A2, role: "assistant" as const, content: "Zweite Antwort" },
];

beforeEach(() => {
  replace.mockReset();
  refresh.mockReset();
  vi.unstubAllGlobals();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Verlassen mitten im Zug", () => {
  it("bricht die laufende Anfrage ab, sobald der Chat verschwindet (kein bezahlter Text für niemanden)", async () => {
    const { fetchMock, handle } = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    const { unmount } = render(<Chat />);
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox"), "Hallo");
    await user.click(screen.getByRole("button", { name: /Senden/ }));
    await waitFor(() => expect(handle.signal).toBeDefined());
    expect(handle.signal!.aborted).toBe(false);

    unmount();

    expect(handle.signal!.aborted).toBe(true);
  });

  it("navigiert nach dem Verlassen nicht mehr (kein router.replace auf einer toten Instanz)", async () => {
    const { fetchMock, handle } = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    const { unmount } = render(<Chat />);
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox"), "Hallo");
    await user.click(screen.getByRole("button", { name: /Senden/ }));
    await waitFor(() => expect(handle.controller).toBeDefined());
    unmount();

    // The "done" still arrives (a race), and it must not move anything any more.
    try {
      handle.controller!.enqueue(encoder.encode(frame("done", { conversationId: "conv-9" })));
      handle.controller!.close();
    } catch {
      // An already aborted stream accepts nothing any more: fine too.
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("was über die Leitung geht", () => {
  it("schickt höchstens die neuesten Nachrichten, die älteren nur als Zeilen-ID, Rolle und Text", async () => {
    const many = Array.from({ length: MAX_TRANSCRIPT_MESSAGES + 6 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content: `m${i}`,
    }));
    // Ends on "assistant"; the next question appends a user message.
    vi.stubGlobal("fetch", okFetch(["ok"], { conversationId: "c" }));
    render(<Chat initialMessages={many} initialConversationId="c" />);
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox"), "Neue Frage");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    const body = sentBody();
    expect(body.messages).toHaveLength(MAX_TRANSCRIPT_MESSAGES);
    expect(body.messages.at(-1)).toMatchObject({ role: "user", content: "Neue Frage" });
    // Older messages never carry attachment bytes.
    for (const message of body.messages.slice(0, -1)) expect(message).not.toHaveProperty("attachments");
    expect(body.conversationId).toBe("c");
  });

  it("schickt die Projekt-ID eines Projekt-Chats mit", async () => {
    vi.stubGlobal("fetch", okFetch(["ok"], { conversationId: "c" }));
    render(<Chat projectId="99999999-9999-4999-8999-999999999999" />);
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    expect(sentBody().projectId).toBe("99999999-9999-4999-8999-999999999999");
  });

  it("navigiert in einem Projekt-Chat zur Projekt-Adresse, in einem freien zur kanonischen", async () => {
    vi.stubGlobal("fetch", okFetch(["ok"], { conversationId: "conv-7" }));
    render(<Chat projectId="99999999-9999-4999-8999-999999999999" />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/projects/99999999-9999-4999-8999-999999999999/chats/conv-7", {
        scroll: false,
      })
    );
  });

  it("navigiert auch unter dem Strict Mode, der den Effekt einmal abräumt und neu startet (Entwicklungsserver, Browser-Tests)", async () => {
    vi.stubGlobal("fetch", okFetch(["ok"], { conversationId: "conv-8" }));
    render(
      <StrictMode>
        <Chat />
      </StrictMode>
    );
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/chats/conv-8", { scroll: false }));
  });
});

describe("Neu erzeugen", () => {
  it("schneidet die letzte Antwort ab, schickt die Frage erneut und nennt die alte Antwort als zu ersetzende", async () => {
    const { fetchMock, handle } = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<Chat initialMessages={thread} initialConversationId="c" />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: /Neu erzeugen/ }));
    await waitFor(() => expect(handle.signal).toBeDefined());

    const body = sentBody();
    expect(body.replaceMessageId).toBe(A2);
    expect(body.messages.at(-1)).toMatchObject({ id: U2, role: "user", content: "Zweite Frage" });
    expect(body.messages.map((m: { id: string }) => m.id)).not.toContain(A2);
    expect(body).not.toHaveProperty("supersededMessageIds");
    // During the turn the old reply is gone, but the question is there.
    const log = screen.getByRole("log");
    expect(within(log).queryByText("Zweite Antwort")).not.toBeInTheDocument();
    expect(within(log).getByText("Zweite Frage")).toBeInTheDocument();
  });

  it("stellt bei einem Fehler die alte Antwort wieder her, statt den Verlauf zu verkürzen", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ detail: "Kaputt" }) }));
    render(<Chat initialMessages={thread} initialConversationId="c" />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: /Neu erzeugen/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Kaputt");
    expect(within(screen.getByRole("log")).getByText("Zweite Antwort")).toBeInTheDocument();
  });

  // #129: a stream that breaks off with AbortError on stop like a real fetch.
  function abortableFetch() {
    const handle: { controller?: ReadableStreamDefaultController<Uint8Array> } = {};
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (handle.controller = c) });
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      (init.signal as AbortSignal).addEventListener("abort", () =>
        handle.controller!.error(new DOMException("aborted", "AbortError"))
      );
      return { ok: true, body, json: async () => ({}) };
    });
    return { fetchMock, handle };
  }

  it("Stopp vor dem ersten Wort: die alte Antwort kommt zurück, weil die Route sie behält", async () => {
    const { fetchMock } = abortableFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<Chat initialMessages={thread} initialConversationId="c" />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: /Neu erzeugen/ }));
    const log = screen.getByRole("log");
    await waitFor(() => expect(within(log).queryByText("Zweite Antwort")).not.toBeInTheDocument());

    await user.click(await screen.findByRole("button", { name: /stoppen/ }));

    expect(await within(log).findByText("Zweite Antwort")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("Stopp nach den ersten Wörtern: der Teiltext ersetzt die alte Antwort, sie kommt nicht zurück", async () => {
    const { fetchMock, handle } = abortableFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<Chat initialMessages={thread} initialConversationId="c" />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: /Neu erzeugen/ }));
    await waitFor(() => expect(handle.controller).toBeDefined());
    handle.controller!.enqueue(encoder.encode(frame("delta", { text: "Neuanfang" })));

    await user.click(await screen.findByRole("button", { name: /stoppen/ }));

    const log = screen.getByRole("log");
    expect(await within(log).findByText("Neuanfang")).toBeInTheDocument();
    expect(within(log).queryByText("Zweite Antwort")).not.toBeInTheDocument();
  });

  it("gibt es nur im Ruhezustand: nicht, solange ein Zug läuft", async () => {
    const { fetchMock, handle } = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<Chat initialMessages={thread} initialConversationId="c" />);
    const user = userEvent.setup();

    expect(screen.getByRole("button", { name: /Neu erzeugen/ })).toBeInTheDocument();
    await user.type(screen.getByRole("textbox"), "Weiter");
    await user.click(screen.getByRole("button", { name: /Senden/ }));
    await waitFor(() => expect(handle.signal).toBeDefined());

    expect(screen.queryByRole("button", { name: /Neu erzeugen/ })).not.toBeInTheDocument();
  });

  it("gibt es nicht ohne Antwort", () => {
    render(<Chat initialMessages={[{ id: U1, role: "user", content: "Nur eine Frage" }]} initialConversationId="c" />);
    expect(screen.queryByRole("button", { name: /Neu erzeugen/ })).not.toBeInTheDocument();
  });
});

describe("Bearbeiten", () => {
  async function edit(user: ReturnType<typeof userEvent.setup>, label: string, next: string) {
    // The pencils sit on the user messages; the second is the second question.
    const buttons = screen.getAllByRole("button", { name: "Nachricht bearbeiten" });
    await user.click(buttons[label === "erste" ? 0 : 1]);
    const field = screen.getByRole("textbox", { name: "Nachricht bearbeiten" });
    await user.clear(field);
    await user.type(field, next);
    await user.click(screen.getByRole("button", { name: "Neu senden" }));
  }

  it("ersetzt die Frage UND alles danach und nennt die überholten Zeilen", async () => {
    const { fetchMock, handle } = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<Chat initialMessages={thread} initialConversationId="c" />);
    const user = userEvent.setup();

    await edit(user, "erste", "Geänderte erste Frage");
    await waitFor(() => expect(handle.signal).toBeDefined());

    const body = sentBody();
    expect(body.supersededMessageIds).toEqual([U1, A1, U2, A2]);
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0]).toMatchObject({ role: "user", content: "Geänderte erste Frage" });
    expect(body.messages[0].id).not.toBe(U1);
    expect(body).not.toHaveProperty("replaceMessageId");
    const log = screen.getByRole("log");
    expect(within(log).queryByText("Erste Antwort")).not.toBeInTheDocument();
    expect(within(log).getByText("Geänderte erste Frage")).toBeInTheDocument();
  });

  it("stellt bei einem Fehler den ganzen alten Verlauf wieder her", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ detail: "Kaputt" }) }));
    render(<Chat initialMessages={thread} initialConversationId="c" />);
    const user = userEvent.setup();

    await edit(user, "erste", "Geänderte erste Frage");

    expect(await screen.findByRole("alert")).toHaveTextContent("Kaputt");
    const log = screen.getByRole("log");
    expect(within(log).getByText("Erste Frage")).toBeInTheDocument();
    expect(within(log).getByText("Zweite Antwort")).toBeInTheDocument();
  });

  it("schickt nichts, wenn der Text gleich geblieben ist", async () => {
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    render(<Chat initialMessages={thread} initialConversationId="c" />);
    const user = userEvent.setup();

    await user.click(screen.getAllByRole("button", { name: "Nachricht bearbeiten" })[0]);
    await user.click(screen.getByRole("button", { name: "Neu senden" }));

    expect(spy).not.toHaveBeenCalled();
  });

  it("bietet während eines laufenden Zugs keinen Stift an", async () => {
    const { fetchMock, handle } = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<Chat initialMessages={thread} initialConversationId="c" />);
    const user = userEvent.setup();

    expect(screen.getAllByRole("button", { name: "Nachricht bearbeiten" })).toHaveLength(2);
    await user.type(screen.getByRole("textbox"), "Weiter");
    await user.click(screen.getByRole("button", { name: /Senden/ }));
    await waitFor(() => expect(handle.signal).toBeDefined());

    expect(screen.queryByRole("button", { name: "Nachricht bearbeiten" })).not.toBeInTheDocument();
  });
});

describe("Zustimmung zur Übermittlung an Z.ai (Server-Key, Rechts-Audit R-1)", () => {
  /** The server's answer: 403 with the machine-readable reason, as api-problem delivers it. */
  const consentRefusal = () => ({
    ok: false,
    status: 403,
    json: async () => ({ kind: "consentRequired", detail: "Bevor ich antworte, brauche ich deine Zustimmung." }),
  });

  it("zeigt statt eines Fehlerbanners den Zustimmungs-Hinweis und lässt die Nachricht im Eingabefeld", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(consentRefusal()));
    render(<Chat />);
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox"), "Meine Idee");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    expect(await screen.findByText("Deine Nachrichten gehen an Z.ai in Singapur")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("Meine Idee");
    expect(screen.queryByText("Meine Idee", { selector: "p, div" })).not.toBeInTheDocument();
  });

  it("Einverstanden speichert die Zustimmung und schickt die wartende Nachricht gleich ab", async () => {
    const fetchMock = vi
      .fn()
      // 1. Zug: abgelehnt
      .mockResolvedValueOnce(consentRefusal())
      // Zustimmung speichern
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, granted: true }) })
      // 2. Zug: klappt
      .mockResolvedValueOnce({
        ok: true,
        body: streamOf([frame("delta", { text: "Fertig" }), frame("done", { conversationId: "c" })]),
        json: async () => ({}),
      });
    vi.stubGlobal("fetch", fetchMock);
    render(<Chat />);
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox"), "Meine Idee");
    await user.click(screen.getByRole("button", { name: /Senden/ }));
    await user.click(await screen.findByRole("button", { name: "Einverstanden und senden" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const [consentUrl, consentInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(consentUrl).toBe("/api/consent/zai");
    expect(consentInit.method).toBe("POST");
    const [chatUrl, chatInit] = fetchMock.mock.calls[2] as [string, RequestInit];
    expect(chatUrl).toBe("/api/chat");
    expect(JSON.parse(chatInit.body as string).messages.at(-1).content).toBe("Meine Idee");
    // The notice is gone as soon as the consent is stored; the reply writes itself at its own pace.
    await waitFor(() =>
      expect(screen.queryByText("Deine Nachrichten gehen an Z.ai in Singapur")).not.toBeInTheDocument()
    );
  });

  it("schickt nichts ab, wenn das Speichern der Zustimmung scheitert, und sagt es", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(consentRefusal())
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) });
    vi.stubGlobal("fetch", fetchMock);
    render(<Chat />);
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox"), "Meine Idee");
    await user.click(screen.getByRole("button", { name: /Senden/ }));
    await user.click(await screen.findByRole("button", { name: "Einverstanden und senden" }));

    expect(await screen.findByText("Das hat nicht geklappt. Bitte versuch es noch einmal.")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Deine Nachrichten gehen an Z.ai in Singapur")).toBeInTheDocument();
  });

  it("führt auf Wunsch zu den Einstellungen, um stattdessen einen eigenen Schlüssel zu nutzen", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(consentRefusal()));
    render(<Chat />);
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox"), "Meine Idee");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    const link = await screen.findByRole("link", { name: "Eigenen Schlüssel nutzen" });
    expect(link.getAttribute("href")).toBe("/settings#api-keys");
  });
});

describe("Sprachmodus", () => {
  // Before the first dictation the chat asks (Chrome and Edge send the recording to Google or Microsoft). The consent is in
  // localStorage per browser; its value is the version of the notice.
  const KEY = "pp-voice-consent";
  const VERSION = "2026-10-17";
  const openVoice = () => screen.getByRole("button", { name: "Sprachmodus öffnen" });

  beforeEach(() => window.localStorage.removeItem(KEY));
  afterEach(() => {
    window.localStorage.removeItem(KEY);
    vi.unstubAllGlobals();
  });

  it("ersetzt mit Zustimmung das Eingabefeld durch die Sprachleiste und gibt es beim Schließen zurück", async () => {
    window.localStorage.setItem(KEY, VERSION);
    render(<Chat />);
    const user = userEvent.setup();

    await user.click(openVoice());
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sprachmodus schliessen" }));
    expect(screen.getByRole("textbox")).toBeInTheDocument();
  });

  it("fragt ohne Zustimmung zuerst und öffnet die Sprachleiste noch nicht", async () => {
    render(<Chat />);
    const user = userEvent.setup();

    await user.click(openVoice());

    const dialog = await screen.findByRole("dialog", { name: "Spracherkennung deines Browsers" });
    expect(within(dialog).getByText(/Google bzw. Microsoft/)).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toBeInTheDocument();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("Abbrechen lässt den Chat unverändert und speichert nichts", async () => {
    render(<Chat />);
    const user = userEvent.setup();

    await user.click(openVoice());
    await user.click(await screen.findByRole("button", { name: "Abbrechen" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("textbox")).toBeInTheDocument();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("Einverstanden merkt sich die Zustimmung und öffnet die Sprachleiste, beim nächsten Mal ohne Frage", async () => {
    const { unmount } = render(<Chat />);
    const user = userEvent.setup();

    await user.click(openVoice());
    await user.click(await screen.findByRole("button", { name: "Einverstanden" }));

    expect(window.localStorage.getItem(KEY)).toBe(VERSION);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    unmount();

    render(<Chat />);
    await user.click(openVoice());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("fragt neu, wenn die gespeicherte Zustimmung zu einer älteren Fassung des Hinweises gehört", async () => {
    window.localStorage.setItem(KEY, "2020-01-01");
    render(<Chat />);
    const user = userEvent.setup();

    await user.click(openVoice());

    expect(await screen.findByRole("dialog", { name: "Spracherkennung deines Browsers" })).toBeInTheDocument();
  });

  it("Widerrufen in der Sprachleiste löscht die Zustimmung, schließt sie und fragt beim nächsten Mal wieder", async () => {
    // The notice with revocation appears only where recognition runs at all (as in the browser).
    class FakeRecognition extends EventTarget {
      continuous = false;
      interimResults = false;
      lang = "";
      onresult = null;
      onerror = null;
      onend = null;
      start() {}
      stop() {}
      abort() {}
    }
    vi.stubGlobal("SpeechRecognition", FakeRecognition);
    window.localStorage.setItem(KEY, VERSION);
    render(<Chat />);
    const user = userEvent.setup();

    await user.click(openVoice());
    await user.click(screen.getByRole("button", { name: "Zustimmung widerrufen" }));

    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect(screen.getByRole("textbox")).toBeInTheDocument();

    await user.click(openVoice());
    expect(await screen.findByRole("dialog", { name: "Spracherkennung deines Browsers" })).toBeInTheDocument();
  });

  it("verweigert der Browser das Mithören, versucht es die Leiste einmal und sagt es, statt in einer Schleife neu zu starten (#423)", async () => {
    // As in the browser: after start() comes `error` one tick later, then `end`.
    const starts = { count: 0 };
    class RefusingRecognition extends EventTarget {
      continuous = false;
      interimResults = false;
      lang = "";
      maxAlternatives = 1;
      onresult = null;
      onerror: ((event: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        starts.count += 1;
        setTimeout(() => {
          this.onerror?.({ error: "not-allowed" });
          this.onend?.();
        }, 0);
      }
      stop() {}
      abort() {}
    }
    vi.stubGlobal("SpeechRecognition", RefusingRecognition);
    window.localStorage.setItem(KEY, VERSION);
    render(<Chat />);
    const user = userEvent.setup();

    await user.click(openVoice());

    expect(await screen.findByText(/Ich darf nicht mithören/, { selector: "p" })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(starts.count).toBe(1);
  });
});

describe("Stopp, wenn der Strom schon geschlossen ist und nur noch geschrieben wird", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("zeigt den Rest sofort und ohne Fehler, statt die Schreibanimation abzuwarten", async () => {
    // The writing animation runs through requestAnimationFrame. Frozen, the reply never finishes by itself: exactly the state "stream
    // closed, text not quite there", in which the stop button stays.
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    vi.stubGlobal("fetch", okFetch(["Fertiger Text"], { conversationId: "c" }));
    render(<Chat initialConversationId="c" />);
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));
    // The stream is closed, but the turn still counts as running (stop instead of send).
    const stop = await screen.findByRole("button", { name: /stoppen/ });
    expect(screen.queryByText("Fertiger Text")).not.toBeInTheDocument();

    await user.click(stop);

    expect(await screen.findByText("Fertiger Text")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Senden/ })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

const FINISHED = "Fertig, dein Prompt ist startklar.";
/** The form in which Finn delivers the finished prompt (server/system-prompt.ts). */
const promptBlock = (text: string) => `\`\`\`text\n${text}\n\`\`\``;
const reply = (text: string, done: Record<string, unknown>) => ({
  ok: true,
  body: streamOf([frame("delta", { text }), frame("done", done)]),
  json: async () => ({}),
});
/** The status region for screen readers (chat.tsx). */
const live = (container: HTMLElement) => container.querySelector("[aria-live='polite']");

async function ask(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.type(screen.getByRole("textbox"), text);
  await user.click(screen.getByRole("button", { name: /Senden/ }));
  expect(await screen.findByRole("button", { name: /Senden/ })).toBeInTheDocument();
}

// #416: the route didn't get to finish the turn with `done` or `error` (platform time limit, a proxy closes the connection cleanly).
// The stream is simply closed afterwards; the turn must not hang like that.
describe("abgeschnittene Antwort (done.truncated, #403)", () => {
  const ADVICE = "Erzeuge sie neu oder bitte mich um eine kürzere Fassung.";

  it("zeigt den Hinweis an der Antwort, sagt ihn an und feiert nicht; nach einer weiteren Frage bleibt er ohne Rat", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          reply(promptBlock("Ein halber Prompt"), { conversationId: "c", assistantMessageId: "t-1", truncated: true })
        )
        .mockResolvedValueOnce(reply(promptBlock("Die ganze Antwort"), { conversationId: "c", assistantMessageId: "t-2" }))
    );
    const { container } = render(<Chat initialConversationId="c" />);
    const user = userEvent.setup();

    await ask(user, "Lang bitte");
    const note = await screen.findByTestId("truncated-note");
    expect(note).toHaveTextContent("Gekürzt: Diese Antwort ist nicht zu Ende geschrieben.");
    expect(note).toHaveTextContent(ADVICE);
    expect(screen.queryByText(FINISHED)).not.toBeInTheDocument();
    expect(live(container)).toHaveTextContent("Gekürzt: Diese Antwort ist nicht zu Ende geschrieben.");

    await ask(user, "Kürzer");
    await waitFor(() => expect(screen.getByText(FINISHED)).toBeInTheDocument());
    // The older reply keeps the notice, without "Regenerate": that applies only to the newest.
    expect(screen.getByTestId("truncated-note")).toHaveTextContent("Gekürzt");
    expect(screen.getByTestId("truncated-note")).not.toHaveTextContent(ADVICE);
    // The marking doesn't go over the wire.
    for (const message of sentBody(1).messages) expect(message).not.toHaveProperty("truncated");
  });

  it("Neu erzeugen ersetzt die gekürzte Antwort, der Hinweis ist weg", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(reply("Halb", { conversationId: "c", assistantMessageId: "r-1", truncated: true }))
        .mockResolvedValueOnce(reply(promptBlock("Ganz"), { conversationId: "c", assistantMessageId: "r-2" }))
    );
    render(<Chat initialConversationId="c" />);
    const user = userEvent.setup();

    await ask(user, "Hi");
    await screen.findByTestId("truncated-note");
    await user.click(screen.getByRole("button", { name: /Neu erzeugen/ }));

    await waitFor(() => expect(screen.getByText(FINISHED)).toBeInTheDocument());
    expect(screen.queryByTestId("truncated-note")).not.toBeInTheDocument();
  });

  it("bleibt, wenn der erste Zug eines neuen Chats auf seine Adresse wechselt und den Chat neu aufbaut", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(reply("Halber Plan", { conversationId: "conv-t", assistantMessageId: A2, truncated: true }))
    );
    const first = render(<Chat />);
    const user = userEvent.setup();
    await ask(user, "Plan");
    expect(replace).toHaveBeenCalledWith("/chats/conv-t", { scroll: false });
    first.unmount();

    // This is how /chats/[id] rebuilds the chat: with the history from the database, without a column for the notice.
    render(
      <Chat
        initialConversationId="conv-t"
        initialMessages={[
          { id: U2, role: "user", content: "Plan" },
          { id: A2, role: "assistant", content: "Halber Plan" },
        ]}
      />
    );

    expect(screen.getByTestId("truncated-note")).toHaveTextContent(ADVICE);
  });

  it("steht auch da, wenn die Antwort nicht gespeichert werden konnte", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(reply("Halb", { conversationId: "c", persistError: "persist_failed", truncated: true }))
    );
    render(<Chat initialConversationId="c" />);

    await ask(userEvent.setup(), "Hi");

    expect(await screen.findByTestId("truncated-note")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("nicht gespeichert");
  });

  it("ohne truncated gibt es keinen Hinweis", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(reply(promptBlock("Fertig"), { conversationId: "c", assistantMessageId: "ok-1" }))
    );
    render(<Chat initialConversationId="c" />);

    await ask(userEvent.setup(), "Hi");

    await waitFor(() => expect(screen.getByText(FINISHED)).toBeInTheDocument());
    expect(screen.queryByTestId("truncated-note")).not.toBeInTheDocument();
  });
});

describe("Abschluss-Markierung nur unter einem fertigen Prompt", () => {
  const QUESTION = "Für wen ist die Einladung, und wann soll das Fest sein?";

  it("bleibt nach Finns Rückfrage aus, die Ansage meldet die fertige Antwort trotzdem", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(QUESTION, { conversationId: "c" })));
    const { container } = render(<Chat initialConversationId="c" />);

    await ask(userEvent.setup(), "Schreib mir eine Einladung");

    // The announcement appears only once the reply is adopted: exactly then the marking would be there too.
    await waitFor(() => expect(live(container)).toHaveTextContent("Antwort fertig."));
    expect(within(screen.getByRole("log")).getByText(QUESTION)).toBeInTheDocument();
    expect(screen.queryByText(FINISHED)).not.toBeInTheDocument();
  });

  it("erscheint nach dem fertigen Prompt", async () => {
    const answer = `Hier ist er:\n\n${promptBlock("Schreibe eine Einladung zum Sommerfest.")}`;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(answer, { conversationId: "c" })));
    render(<Chat initialConversationId="c" />);

    await ask(userEvent.setup(), "Schreib mir eine Einladung");

    await waitFor(() => expect(screen.getByText(FINISHED)).toBeInTheDocument());
  });

  it("zählt nur die letzte Antwort: eine Rückfrage nach einem früheren Prompt zeigt sie nicht", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(QUESTION, { conversationId: "c" })));
    const { container } = render(
      <Chat
        initialConversationId="c"
        initialMessages={[
          { id: U1, role: "user", content: "Schreib mir eine Einladung" },
          { id: A1, role: "assistant", content: promptBlock("Schreibe eine Einladung.") },
        ]}
      />
    );

    await ask(userEvent.setup(), "Mach daraus ein Sommerfest");

    await waitFor(() => expect(live(container)).toHaveTextContent("Antwort fertig."));
    expect(screen.queryByText(FINISHED)).not.toBeInTheDocument();
  });
});

describe("Strom, der ohne done und ohne error endet (#416)", () => {
  const cutOff = (frames: string[]) => ({ ok: true, body: streamOf(frames), json: async () => ({}) });

  it("mit Text: die Antwort bleibt stehen, eine Warnung sagt, was war, und die Eingabe ist wieder frei", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          cutOff([
            frame("meta", { conversationId: "c" }),
            frame("delta", { text: "Halb " }),
            frame("delta", { text: "fertig" }),
            // With a prompt in the reply, the completion marking would stay visible without the abort.
            frame("delta", { text: `\n\n${promptBlock("Ein Prompt")}` }),
          ])
        )
        .mockResolvedValueOnce(cutOff([frame("delta", { text: "Weiter geht es" }), frame("done", { conversationId: "c" })]))
    );
    render(<Chat initialConversationId="c" />);
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    expect(await screen.findByRole("button", { name: /Senden/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /stoppen/ })).not.toBeInTheDocument();
    expect(within(screen.getByRole("log")).getByText("Halb fertig")).toBeInTheDocument();
    // The prompt in the reply brings its own status regions, so the warning itself is searched for.
    expect(screen.getByText(/Verbindung ist mitten in der Antwort abgebrochen/)).toHaveAttribute("role", "status");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // No celebration for a reply that didn't finish.
    expect(screen.queryByText(FINISHED)).not.toBeInTheDocument();

    // The next turn runs like any other. Wait for its end first: the reply moves from the preview into the result, and a node found
    // earlier would no longer be in the document afterwards.
    await user.type(screen.getByRole("textbox"), "Und jetzt?");
    await user.click(screen.getByRole("button", { name: /Senden/ }));
    expect(await screen.findByRole("button", { name: /Senden/ })).toBeInTheDocument();
    expect(within(screen.getByRole("log")).getByText("Weiter geht es")).toBeInTheDocument();
  });

  it("ohne Text: die Frage kommt zurück ins Feld, die Meldung steht da, und Erneut senden schickt sie noch einmal", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(cutOff([frame("meta", { conversationId: "c", userMessageId: U1 })]))
      .mockResolvedValueOnce(cutOff([frame("delta", { text: "Jetzt klappt es" }), frame("done", { conversationId: "c" })]));
    vi.stubGlobal("fetch", fetchMock);
    render(<Chat initialConversationId="c" />);
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox"), "Meine Frage");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Die Verbindung ist abgebrochen, bevor eine Antwort kam. Bitte versuch es noch einmal."
    );
    expect(screen.getByRole("textbox")).toHaveValue("Meine Frage");
    expect(screen.queryByRole("log")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Senden/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Erneut senden/ }));

    expect(await screen.findByRole("button", { name: /Senden/ })).toBeInTheDocument();
    expect(within(screen.getByRole("log")).getByText("Jetzt klappt es")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentBody(1).messages.at(-1)).toMatchObject({ role: "user", content: "Meine Frage" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("ein Rahmen, den die Verbindung mittendrin abschneidet, zählt nicht als Abschluss", async () => {
    // Without the two line breaks at the end the `done` never fully arrived.
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(cutOff([frame("delta", { text: "Teil" }), 'event: done\ndata: {"conv'])));
    render(<Chat initialConversationId="c" />);
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    expect(await screen.findByRole("button", { name: /Senden/ })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Verbindung ist mitten in der Antwort abgebrochen");
  });
});

describe("Antwort, die schon im Gang ist", () => {
  it("ein zweites Senden während des Zugs wird ignoriert (kein zweiter Request)", async () => {
    const { fetchMock, handle } = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<Chat />);
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox"), "Eins");
    await user.click(screen.getByRole("button", { name: /Senden/ }));
    await waitFor(() => expect(handle.signal).toBeDefined());
    // The send button has become the stop button; Enter in the field doesn't send again.
    await user.type(screen.getByRole("textbox"), "Zwei{Enter}");

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
