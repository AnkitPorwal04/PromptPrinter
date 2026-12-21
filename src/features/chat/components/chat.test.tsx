import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Chat } from "./chat";

const replace = vi.fn();
const refresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh }),
}));

// The key notice contains the key field, which reports back as a toast. In the app the ToastProvider sits in the (app) layout, not
// in this test.
vi.mock("@/shared/ui/toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

// Pre-flight failures (400/401/403/429) still return a plain JSON problem
// response, unchanged by streaming, see /api/chat.
function mockFetchOnce(body: unknown, ok = true) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok,
      json: async () => body,
    })
  );
}

function sseFrame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

// A successful reply is streamed as the route's own SSE protocol: zero or
// more "delta" events, then exactly one "done" (or "error"). `events` takes
// just the deltas' text plus the final "done" payload for brevity.
function mockStreamingFetch(deltas: string[], done: Record<string, unknown> = {}) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const text of deltas) controller.enqueue(encoder.encode(sseFrame("delta", { text })));
      controller.enqueue(encoder.encode(sseFrame("done", done)));
      controller.close();
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, body, json: async () => ({}) })
  );
}

describe("Chat", () => {
  beforeEach(() => {
    replace.mockReset();
    refresh.mockReset();
    vi.unstubAllGlobals();
  });

  it("shows just Finn's greeting when there are no messages", () => {
    render(<Chat />);
    expect(screen.getByText("Woran arbeiten wir?")).toBeInTheDocument();
  });

  it("personalizes the greeting with the user's name when given", () => {
    render(<Chat name="Kasum" />);
    expect(screen.getByText("Woran arbeiten wir, Kasum?")).toBeInTheDocument();
  });

  // "Use as starting point" (?from=): the starting text is in the field, the cursor at the end of the first line, sending only on request.
  it("setzt einen Starttext ins Eingabefeld, ohne ihn zu senden", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const start = "Pass diesen Prompt an: \n\nSchreib eine Einladung.";
    render(<Chat initialInput={start} />);
    const field = screen.getByPlaceholderText("Beschreib, woran wir arbeiten…") as HTMLTextAreaElement;
    expect(field.value).toBe(start);
    await waitFor(() => expect(field).toHaveFocus());
    expect(field.selectionStart).toBe("Pass diesen Prompt an: ".length);
    expect(fetch).not.toHaveBeenCalled();
  });

  // Starting ideas in the empty chat (#156): a tap fills the field, nothing is sent.
  describe("Startideen im leeren Chat", () => {
    it("füllt das Eingabefeld mit der gewählten Idee, setzt den Fokus und sendet nicht", async () => {
      vi.stubGlobal("fetch", vi.fn());
      render(<Chat />);
      const user = userEvent.setup();

      await user.click(screen.getByRole("button", { name: /Brief an meinen Vermieter/ }));

      const field = screen.getByPlaceholderText("Beschreib, woran wir arbeiten…") as HTMLTextAreaElement;
      expect(field.value).toBe("Ein Prompt für einen Brief an meinen Vermieter wegen Schimmel");
      await waitFor(() => expect(field).toHaveFocus());
      expect(fetch).not.toHaveBeenCalled();
    });

    it("zeigt in einem Projekt-Chat keine Startideen (er hat seinen eigenen Kontext)", () => {
      render(<Chat projectId="p1" />);
      expect(screen.queryByText("Zum Beispiel")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Ein Prompt für/ })).not.toBeInTheDocument();
    });

    it("blendet die Ideen aus, sobald der Chat eine Nachricht hat", () => {
      render(<Chat initialMessages={[{ id: "m1", role: "user", content: "Hallo" }]} />);
      expect(screen.queryByText("Zum Beispiel")).not.toBeInTheDocument();
    });
  });

  it("sends a message, shows it optimistically, and renders the streamed reply", async () => {
    mockStreamingFetch(["Hier ", "ist dein Plan."], { conversationId: "conv-1" });
    render(<Chat />);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Hallo Finn");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    expect(screen.getByText("Hallo Finn")).toBeInTheDocument();
    // A reply is written out in the live preview bubble first and only moves
    // into the result panel once it's fully revealed (see chat.tsx), so the
    // node carrying the text is replaced mid-turn. Wait for the turn to settle
    // (send button back) and query the DOM again, rather than holding on to a
    // node captured during the transition.
    await screen.findByRole("button", { name: /Senden/ });
    expect(screen.getByText("Hier ist dein Plan.")).toBeInTheDocument();

    // Each outgoing user message carries a client-generated id (React key,
    // see chat.tsx's Msg type), so the body can't be a fixed JSON string
    // anymore, parse it and check structurally instead.
    const call = (fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(call[0]).toBe("/api/chat");
    expect(call[1].method).toBe("POST");
    const body = JSON.parse(call[1].body);
    expect(body.messages).toEqual([
      { id: expect.any(String), role: "user", content: "Hallo Finn" },
    ]);
  });

  it("redirects to the canonical chat URL once a fresh conversationId comes back", async () => {
    mockStreamingFetch(["Antwort"], { conversationId: "conv-42" });
    render(<Chat />);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    await screen.findByText("Antwort");
    expect(replace).toHaveBeenCalledWith("/chats/conv-42", { scroll: false });
    expect(refresh).toHaveBeenCalled();
  });

  // K-1: the route sends `meta` — carrying the fresh
  // conversationId — well before the reply is done, since openTurn creates
  // the conversation before ever calling the model. Navigating to the
  // canonical URL right there used to unmount this very component
  // (/chats/new and /chats/[id] are different route segments, each with
  // their own server component), aborting the stream before a single token
  // had landed — the answer was fully generated and persisted, just never
  // shown until a manual reload. Only `done`, after the route's own
  // completeTurn has already written the reply, may move the address bar.
  it("does not navigate on `meta`, only after the reply is safely persisted on `done`", async () => {
    let controllerRef!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controllerRef = controller;
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, body, json: async () => ({}) }));
    render(<Chat />);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    const encoder = new TextEncoder();
    controllerRef.enqueue(encoder.encode(sseFrame("meta", { conversationId: "conv-77" })));
    controllerRef.enqueue(encoder.encode(sseFrame("delta", { text: "Antwort kommt" })));
    await screen.findByText("Antwort kommt");

    // Mid-stream is exactly the moment the old code navigated — and with it,
    // unmounted itself.
    expect(replace).not.toHaveBeenCalled();

    controllerRef.enqueue(encoder.encode(sseFrame("done", { conversationId: "conv-77" })));
    controllerRef.close();

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/chats/conv-77", { scroll: false })
    );
  });

  // The provider hiccuped on something transient and the server is already on
  // its next attempt (llm-retry.ts, SSE `status`). The user sees a calm "this
  // is taking a little longer" instead of a spinner that looks stuck, and it
  // goes away again with the first word.
  it("says it is taking longer while the server retries, and drops the hint at the first word", async () => {
    let controllerRef!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controllerRef = controller;
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, body, json: async () => ({}) }));
    render(<Chat />);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    const encoder = new TextEncoder();
    controllerRef.enqueue(encoder.encode(sseFrame("meta", { conversationId: "conv-1" })));
    expect(await screen.findByText("Schreibt…")).toBeInTheDocument();

    controllerRef.enqueue(
      encoder.encode(sseFrame("status", { phase: "retrying", attempt: 2, maxAttempts: 3 }))
    );
    expect(await screen.findByText(/Das dauert gerade etwas länger/)).toBeInTheDocument();
    expect(screen.queryByText("Schreibt…")).not.toBeInTheDocument();

    controllerRef.enqueue(encoder.encode(sseFrame("delta", { text: "Da bin ich" })));
    await screen.findByText("Da bin ich");
    expect(screen.queryByText(/Das dauert gerade etwas länger/)).not.toBeInTheDocument();

    controllerRef.enqueue(encoder.encode(sseFrame("done", { conversationId: "conv-1" })));
    controllerRef.close();
    await waitFor(() => expect(replace).toHaveBeenCalled());
  });

  it("ignores a status event it does not know", async () => {
    let controllerRef!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controllerRef = controller;
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, body, json: async () => ({}) }));
    render(<Chat />);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    const encoder = new TextEncoder();
    controllerRef.enqueue(encoder.encode(sseFrame("status", { phase: "something-new" })));
    expect(await screen.findByText("Schreibt…")).toBeInTheDocument();
    expect(screen.queryByText(/Das dauert gerade etwas länger/)).not.toBeInTheDocument();

    controllerRef.enqueue(encoder.encode(sseFrame("done", {})));
    controllerRef.close();
  });

  // If completeTurn itself failed, the DB has the question but not the
  // reply — navigating (and so remounting on a fresh initialMessages fetch)
  // would lose the on-screen answer immediately instead of "on the next
  // reload", which is what the persist warning tells the user.
  it("does not navigate when the reply could not be persisted", async () => {
    mockStreamingFetch(["Antwort da"], {
      conversationId: "conv-88",
      persistError: "insert failed",
    });
    render(<Chat />);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    await screen.findByRole("status");
    expect(replace).not.toHaveBeenCalled();
  });

  it("does not redirect again once a conversationId is already established", async () => {
    mockStreamingFetch(["Zweite Antwort"], { conversationId: "conv-1" });
    render(
      <Chat
        initialConversationId="conv-1"
        initialMessages={[
          { id: "m1", role: "user", content: "erste Frage" },
          { id: "m2", role: "assistant", content: "erste Antwort" },
        ]}
      />
    );

    const user = userEvent.setup();
    await user.type(
      screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"),
      "noch was"
    );
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    await screen.findByText("Zweite Antwort");
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows an error and keeps the composer usable when the request fails", async () => {
    mockFetchOnce({ detail: "Server explodiert" }, false);
    render(<Chat />);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Server explodiert");
  });

  it("shows an error when the stream fails mid-generation", async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(sseFrame("delta", { text: "Teilweise" })));
        controller.enqueue(encoder.encode(sseFrame("error", { detail: "Anbieter offline" })));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, body, json: async () => ({}) }));
    render(<Chat />);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Anbieter offline");
    // The failed turn was never committed to the transcript.
    expect(screen.queryByText("Teilweise")).not.toBeInTheDocument();
  });

  // #210: the protocol has a shared schema (shared/lib/chat-stream.ts). A broken payload is a protocol error with its own message, not
  // a dropped connection: there is no "connection interrupted" warning, and the partial text is not left standing as the reply.
  it.each([
    ["kein JSON", "event: delta\ndata: {kaputt\n\n"],
    ["falscher Typ", sseFrame("delta", { text: 5 })],
    ["fehlendes Feld", sseFrame("error", {})],
  ])("meldet eine kaputte Nutzlast (%s) als Protokollfehler, nicht als Verbindungsabbruch", async (_name, broken) => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(sseFrame("delta", { text: "Teilweise" })));
        controller.enqueue(encoder.encode(broken));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, body, json: async () => ({}) }));
    render(<Chat />);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Die Antwort war unlesbar");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByText("Teilweise")).not.toBeInTheDocument();
  });

  it("ignoriert ein Ereignis, das dieser Client nicht kennt", async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(sseFrame("zukunft", { irgendwas: true })));
        controller.enqueue(encoder.encode(sseFrame("delta", { text: "Antwort da" })));
        controller.enqueue(encoder.encode(sseFrame("done", { mode: "generated", conversationId: "conv-3" })));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, body, json: async () => ({}) }));
    render(<Chat />);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    // The turn ran through to done: only there does the first turn of a new chat navigate.
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/chats/conv-3", { scroll: false }), {
      timeout: 10_000,
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  // QA finding E-2: a network drop mid-stream (not the provider reporting a
  // real failure, and not a user-initiated stop) used to discard whatever text
  // had already streamed in. The route may have already persisted it server-
  // side, so losing the on-screen text too left the user with neither.
  it("keeps the partial reply and warns, instead of erroring, when the connection drops mid-stream", async () => {
    let controllerRef!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controllerRef = controller;
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, body, json: async () => ({}) }));
    render(<Chat />);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    const encoder = new TextEncoder();
    controllerRef.enqueue(encoder.encode(sseFrame("delta", { text: "Halb fertiger Text" })));
    await screen.findByText("Halb fertiger Text");

    // Not an AbortError (that's a user-initiated stop) and not an "error"
    // event (that's the route reporting a real failure) — a plain connection
    // failure, the shape a dropped network connection actually throws as.
    controllerRef.error(new TypeError("Failed to fetch"));

    expect(await screen.findByRole("button", { name: /Senden/ })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Halb fertiger Text")).toBeInTheDocument();
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Verbindung ist mitten in der Antwort abgebrochen"
    );
  });

  it("warns without blocking the composer when the reply couldn't be persisted", async () => {
    mockStreamingFetch(["Antwort da"], { persistError: "insert failed" });
    render(<Chat />);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    // Settle the turn first: while the reply is still being written the
    // preview bubble carries its own role="status" ("Schreibt…"), so querying
    // by that role mid-stream would match the wrong element.
    await screen.findByRole("button", { name: /Senden/ });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "konnte aber gerade nicht gespeichert werden"
    );
    // The warning must not block the composer, the input is only empty
    // (post-send), not stuck loading, typing re-enables the send button.
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "weiter geht's");
    expect(screen.getByRole("button", { name: /Senden/ })).not.toBeDisabled();
  });

  it("clears a persist warning once the next turn saves successfully", async () => {
    mockStreamingFetch(["Erste Antwort"], { persistError: "insert failed" });
    render(<Chat />);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));
    await screen.findByRole("status");

    mockStreamingFetch(["Zweite Antwort"], { conversationId: "conv-9" });
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Nochmal");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    // Again, only meaningful once the turn has settled: the live "Schreibt…"
    // indicator is itself a role="status", so this must not run mid-stream.
    await screen.findByRole("button", { name: /Senden/ });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  // The client used to invent its own UUID for every message it generated and sent exactly that as replaceMessageId to the route. The
  // route then deleted a row that never existed: counted live, 4 messages became 5, and both replies stood one below the other after a
  // reload.
  it("regeneriert mit der echten, vom Server vergebenen ID — nicht mit einer erfundenen", async () => {
    mockStreamingFetch(["Antwort eins"], {
      conversationId: "conv-1",
      assistantMessageId: "asst-real-1",
    });
    render(<Chat />);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));
    await screen.findByText("Antwort eins");
    await screen.findByRole("button", { name: /Senden/ });

    mockStreamingFetch(["Antwort zwei"], { conversationId: "conv-1" });
    await user.click(screen.getByRole("button", { name: /Neu erzeugen/ }));
    await screen.findByText("Antwort zwei");

    const call = (fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    const body = JSON.parse(call[1].body);
    expect(body.replaceMessageId).toBe("asst-real-1");
  });

  it("swaps send for a stop button while a request is in flight, streaming text in as it grows", async () => {
    let controllerRef!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controllerRef = controller;
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, body, json: async () => ({}) }));
    render(<Chat />);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    expect(screen.queryByRole("button", { name: /Senden/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /stoppen/ })).not.toBeDisabled();

    const encoder = new TextEncoder();
    controllerRef.enqueue(encoder.encode(sseFrame("delta", { text: "spät" })));
    expect(await screen.findByText("spät")).toBeInTheDocument();
    // Still in flight (no "done" yet), the stop button stays up while the
    // live preview bubble is showing partial text.
    expect(screen.getByRole("button", { name: /stoppen/ })).toBeInTheDocument();

    controllerRef.enqueue(encoder.encode(sseFrame("done", {})));
    controllerRef.close();
    await screen.findByText("spät");
    expect(await screen.findByRole("button", { name: /Senden/ })).toBeInTheDocument();
  });

  it("stops generation on click, keeping whatever text had already streamed in", async () => {
    // Mirrors what really happens on abort: fetch() itself has already
    // resolved (the response headers arrived), it's the body *read* that
    // rejects once the connection tears down, so the abort listener errors
    // the stream's controller rather than rejecting the fetch call.
    let controllerRef!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controllerRef = controller;
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const signal = init.signal as AbortSignal;
        signal.addEventListener("abort", () => {
          controllerRef.error(new DOMException("aborted", "AbortError"));
        });
        return { ok: true, body, json: async () => ({}) };
      })
    );
    render(<Chat />);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Beschreib, woran wir arbeiten…"), "Hi");
    await user.click(screen.getByRole("button", { name: /Senden/ }));

    const encoder = new TextEncoder();
    controllerRef.enqueue(encoder.encode(sseFrame("delta", { text: "Teilweise da" })));
    await screen.findByText("Teilweise da");

    await user.click(screen.getByRole("button", { name: /stoppen/ }));

    // The partial reply is kept, not discarded, and no error banner appears
    // for a stop the user asked for.
    expect(await screen.findByRole("button", { name: /Senden/ })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  // QA finding F-4: a failed turn used to leave the user's message in the
  // thread with no reply AND clear the composer, so the text was gone and the
  // transcript carried two consecutive user turns as soon as they typed again
  // — a shape BYOK-Anthropic rejects outright.
  describe("a failed turn (QA finding F-4)", () => {
    async function failWith(body: Record<string, unknown>) {
      mockFetchOnce(body, false);
      render(<Chat />);
      await userEvent.type(screen.getByRole("textbox"), "Baue mir eine Todo-App");
      await userEvent.click(screen.getByRole("button", { name: /Senden/ }));
    }

    it("takes the unsent message back out of the transcript", async () => {
      await failWith({ detail: "Chat fehlgeschlagen" });
      // The thread is rendered as role="log"; with the optimistic message rolled
      // back the chat is empty again and the greeting takes its place. Asserting
      // on the absence of the text alone would pass trivially, since the same
      // string is now sitting in the composer.
      expect(screen.queryByRole("log")).not.toBeInTheDocument();
      expect(screen.getByText("Woran arbeiten wir?")).toBeInTheDocument();
    });

    it("puts the text back in the composer instead of losing it", async () => {
      await failWith({ detail: "Chat fehlgeschlagen" });
      expect(screen.getByRole("textbox")).toHaveValue("Baue mir eine Todo-App");
    });

    it("shows the failure with a way to act on it", async () => {
      await failWith({ detail: "Chat fehlgeschlagen" });
      expect(screen.getByRole("alert")).toHaveTextContent("Chat fehlgeschlagen");
      expect(screen.getByRole("button", { name: /Erneut senden/ })).toBeInTheDocument();
    });

    it("retries the same text on demand", async () => {
      await failWith({ detail: "Chat fehlgeschlagen" });
      mockStreamingFetch(["Klar,"], { conversationId: "conv-1" });

      await userEvent.click(screen.getByRole("button", { name: /Erneut senden/ }));

      // Searched in the history: before sending, the same text is in the input, and a <textarea> carries its value as a text node. A search
      // in the whole document would hit the field and stay green even if the button sends nothing.
      const log = await screen.findByRole("log");
      expect(await within(log).findByText("Baue mir eine Todo-App")).toBeInTheDocument();
      expect(screen.getByRole("textbox")).toHaveValue("");
    });

    it("says how long a rate limit lasts rather than leaving the user guessing", async () => {
      await failWith({ detail: "Zu viele Anfragen.", retryAfter: 120 });
      expect(screen.getByRole("alert")).toHaveTextContent("in 2 Minuten");
    });

    it("offers no retry while rate-limited, since it would only 429 again", async () => {
      await failWith({ detail: "Zu viele Anfragen.", retryAfter: 120 });
      expect(screen.queryByRole("button", { name: /Erneut senden/ })).not.toBeInTheDocument();
    });
  });

  // Audit 23.09.2026, F-1: Free chats only with an own key. A new Free
  // account used to learn that only after sending its first idea, from a red
  // banner whose "Erneut senden" repeated the same 403 forever.
  describe("Free without an own key (Audit 23.09.2026, F-1)", () => {
    it("says so before the first message, with the ways forward", () => {
      render(<Chat needsKey />);
      expect(screen.getByText(/brauche ich deinen eigenen KI-Key/)).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "Anderer Anbieter? Zu den Einstellungen" })
      ).toHaveAttribute("href", "/settings#api-keys");
      // There is nothing to buy: the notice only leads to the own key, never to billing.
      expect(screen.queryByRole("link", { name: /\bPro\b/ })).not.toBeInTheDocument();
      expect(screen.queryByText(/\bPro\b/)).not.toBeInTheDocument();
      const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
      expect(hrefs).not.toContain("/billing");
    });

    // The way to a key used to be guesswork. Now the instructions are in the notice and the field sits right below.
    it("explains how to get a free Gemini key and takes the key right there", () => {
      render(<Chat needsKey />);
      const aiStudio = screen.getByRole("link", { name: /Google AI Studio öffnen/ });
      expect(aiStudio).toHaveAttribute("href", "https://aistudio.google.com/apikey");
      expect(aiStudio).toHaveAttribute("target", "_blank");
      expect(aiStudio).toHaveAttribute("rel", expect.stringContaining("noopener"));
      expect(screen.getByPlaceholderText(/API-Key einfügen/)).toBeInTheDocument();
    });

    it("drops the notice as soon as a key is connected, and keeps the typed idea", async () => {
      mockFetchOnce({ ok: true });
      render(<Chat needsKey />);
      await userEvent.type(screen.getByRole("textbox"), "Baue mir eine Todo-App");
      await userEvent.type(screen.getByPlaceholderText(/API-Key einfügen/), "AIzaSyExampleKey");
      await userEvent.click(screen.getByRole("button", { name: "Key hinzufügen" }));

      await waitFor(() =>
        expect(screen.queryByText(/brauche ich deinen eigenen KI-Key/)).not.toBeInTheDocument()
      );
      expect(screen.getByRole("textbox")).toHaveValue("Baue mir eine Todo-App");
    });

    it("shows no key notice for an account that can chat", () => {
      render(<Chat />);
      expect(screen.queryByText(/brauche ich deinen eigenen KI-Key/)).not.toBeInTheDocument();
    });

    it("turns a 403 byokRequired into the notice instead of a retry banner", async () => {
      mockFetchOnce(
        { detail: "Free läuft nur mit deinem eigenen KI-Key.", kind: "byokRequired" },
        false
      );
      render(<Chat />);
      await userEvent.type(screen.getByRole("textbox"), "Baue mir eine Todo-App");
      await userEvent.click(screen.getByRole("button", { name: /Senden/ }));

      expect(await screen.findByText(/brauche ich deinen eigenen KI-Key/)).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Erneut senden/ })).not.toBeInTheDocument();
      // The idea is not lost, it waits in the composer for after the key.
      expect(screen.getByRole("textbox")).toHaveValue("Baue mir eine Todo-App");
    });
  });
  // QA finding U-3: `pending` was replaced on every delta and sat in the
  // scroll effect's dependencies, so an animated scroll fired per token. The
  // page fought the user for control at the exact moment they were waiting.
  describe("scroll behaviour while streaming (QA finding U-3)", () => {
    // Restored afterwards: this replaces the prototype stub vitest.setup.ts
    // installs globally, and leaving a spy behind would leak into other files.
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    afterEach(() => {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    });

    it("never animates the scroll while text is still arriving", async () => {
      const scrollIntoView = vi.fn();
      Element.prototype.scrollIntoView = scrollIntoView;
      mockStreamingFetch(["Hier ", "ist ", "dein ", "Prompt"], { conversationId: "conv-1" });

      render(<Chat />);
      await userEvent.type(screen.getByRole("textbox"), "Baue mir eine Todo-App");
      await userEvent.click(screen.getByRole("button", { name: /Senden/ }));

      const duringStream = scrollIntoView.mock.calls.filter(
        (call) => (call[0] as ScrollIntoViewOptions)?.block === "end"
      );
      expect(duringStream.length).toBeGreaterThan(0);
      for (const call of duringStream) {
        expect((call[0] as ScrollIntoViewOptions).behavior).toBe("auto");
      }
    });

    it("animates once at the end, when the finished result comes into view", async () => {
      const scrollIntoView = vi.fn();
      Element.prototype.scrollIntoView = scrollIntoView;
      mockStreamingFetch(["Fertig"], { conversationId: "conv-1" });

      render(<Chat />);
      await userEvent.type(screen.getByRole("textbox"), "Baue mir eine Todo-App");
      await userEvent.click(screen.getByRole("button", { name: /Senden/ }));
      // The reply lands in the live preview bubble first and only moves into
      // the result panel once fully revealed, and the scroll to it happens in
      // an effect after that commit. Waiting on the send button coming back is
      // one step too early and made this flaky (~1 run in 3), so wait for the
      // observable end state itself.
      await waitFor(() => {
        const toResult = scrollIntoView.mock.calls.filter(
          (call) => (call[0] as ScrollIntoViewOptions)?.block === "start"
        );
        expect(toResult.length).toBeGreaterThan(0);
        expect((toResult.at(-1)![0] as ScrollIntoViewOptions).behavior).toBe("smooth");
      });
    });
  });
  // QA finding A-1: aria-live sat on the whole transcript including the
  // streaming reply, so every delta changed a live region and screen readers
  // re-read the growing text token by token.
  describe("screen reader announcements (QA finding A-1)", () => {
    it("does not make the transcript itself a live region", async () => {
      mockStreamingFetch(["Fertig"], { conversationId: "conv-1" });
      render(<Chat />);
      await userEvent.type(screen.getByRole("textbox"), "Hi");
      await userEvent.click(screen.getByRole("button", { name: /Senden/ }));
      await screen.findByRole("button", { name: /Senden/ });

      expect(screen.getByRole("log")).not.toHaveAttribute("aria-live");
    });

    it("announces that the answer is finished, once, rather than as it arrives", async () => {
      mockStreamingFetch(["Hier ", "ist ", "dein ", "Prompt"], { conversationId: "conv-1" });
      const { container } = render(<Chat />);
      await userEvent.type(screen.getByRole("textbox"), "Hi");
      await userEvent.click(screen.getByRole("button", { name: /Senden/ }));
      await screen.findByRole("button", { name: /Senden/ });

      // Exactly ONE region carries the status: a screen reader reads two with the same text twice (#444).
      const regions = container.querySelectorAll("[aria-live='polite'][aria-atomic='true']");
      expect(regions).toHaveLength(1);
      const [live] = regions;
      expect(live).toHaveTextContent("Antwort fertig.");
      // The reply text itself must never be what a live region carries.
      expect(live).not.toHaveTextContent("Hier ist dein Prompt");
    });
  });
  // Audit 23.09.2026: the picker (QA F-3) is gone again. Nobody used it and the
  // model ignored the chosen tool anyway; Finn asks about the tool in
  // conversation instead.
  describe("no target tool", () => {
    it("offers no picker and sends no target", async () => {
      mockStreamingFetch(["ok"], { conversationId: "conv-1" });
      render(<Chat />);

      expect(screen.queryByRole("button", { name: /Ziel-Tool/ })).not.toBeInTheDocument();
      await userEvent.type(screen.getByRole("textbox"), "Hi");
      await userEvent.click(screen.getByRole("button", { name: /Senden/ }));

      const body = JSON.parse((fetch as ReturnType<typeof vi.fn>).mock.calls[0][1].body);
      expect(body).not.toHaveProperty("target");
    });
  });

  // Photos and files: from the "+" via the preview in the composer to the request, and what happens to the files afterwards.
  describe("attachments", () => {
    const NOTES = () => new File(["# Anforderungen"], "notes.md", { type: "text/markdown" });
    const NOTES_BASE64 = Buffer.from("# Anforderungen").toString("base64");
    const USER_ID = "11111111-1111-4111-8111-111111111111";
    const REPLY_ID = "22222222-2222-4222-8222-222222222222";

    async function attach(user: ReturnType<typeof userEvent.setup>, file: File) {
      await user.upload(screen.getByTestId("attachment-input"), file);
      // Wait for the NAME, not the list: the list already appears with the placeholder while the file is still being processed.
      await screen.findByText(file.name);
    }
    const textbox = () => screen.getByRole("textbox");
    const sentBody = (call = 0) =>
      JSON.parse((fetch as ReturnType<typeof vi.fn>).mock.calls[call][1].body);

    it("shows a chosen file in the composer before anything is sent", async () => {
      render(<Chat />);
      const user = userEvent.setup();

      await attach(user, NOTES());

      expect(screen.getByText("notes.md")).toBeInTheDocument();
    });

    it("sends the file's bytes with the new message and nothing else", async () => {
      mockStreamingFetch(["Gelesen."], { conversationId: "conv-1" });
      render(<Chat />);
      const user = userEvent.setup();

      await attach(user, NOTES());
      await user.type(textbox(), "Bau das nach");
      await user.click(screen.getByRole("button", { name: /Senden/ }));

      expect(sentBody().messages).toEqual([
        {
          id: expect.any(String),
          role: "user",
          content: "Bau das nach",
          attachments: [{ name: "notes.md", mediaType: "text/plain", data: NOTES_BASE64 }],
        },
      ]);
    });

    it("moves the file from the composer into the sent message", async () => {
      mockStreamingFetch(["Gelesen."], { conversationId: "conv-1" });
      render(<Chat />);
      const user = userEvent.setup();

      await attach(user, NOTES());
      await user.type(textbox(), "Bau das nach");
      await user.click(screen.getByRole("button", { name: /Senden/ }));

      // Exactly ONE list "Attachments" remains: the one on the bubble. The one in the composer is emptied.
      const lists = await screen.findAllByRole("list", { name: "Anhänge" });
      expect(lists).toHaveLength(1);
      expect(within(screen.getByRole("log")).getByText("notes.md")).toBeInTheDocument();
    });

    it("does not send a message that has files but no words", async () => {
      mockStreamingFetch(["x"], {});
      render(<Chat />);
      const user = userEvent.setup();

      await attach(user, NOTES());

      expect(screen.getByRole("button", { name: /Senden/ })).toBeDisabled();
      await user.type(textbox(), "{Enter}");
      expect(fetch).not.toHaveBeenCalled();
    });

    it("clears the files with the text, the next message starts clean", async () => {
      mockStreamingFetch(["Erste"], { conversationId: "conv-1" });
      render(<Chat />);
      const user = userEvent.setup();
      await attach(user, NOTES());
      await user.type(textbox(), "Bau das nach");
      await user.click(screen.getByRole("button", { name: /Senden/ }));
      await screen.findByRole("button", { name: /Senden/ });

      mockStreamingFetch(["Zweite"], { conversationId: "conv-1" });
      await user.type(textbox(), "Und jetzt dunkel");
      await user.click(screen.getByRole("button", { name: /Senden/ }));
      await screen.findByText("Zweite");

      // The second message carries no files: they went out with the first.
      const second = sentBody(0);
      expect(second.messages.at(-1)).not.toHaveProperty("attachments");
      // And the first, already sent, is not sent again.
      expect(second.messages[0]).not.toHaveProperty("attachments");
    });

    it("puts the files back when the turn fails, so nothing has to be picked again", async () => {
      mockFetchOnce({ detail: "Chat fehlgeschlagen" }, false);
      render(<Chat />);
      const user = userEvent.setup();

      await attach(user, NOTES());
      await user.type(textbox(), "Bau das nach");
      await user.click(screen.getByRole("button", { name: /Senden/ }));

      expect(await screen.findByRole("alert")).toHaveTextContent("Chat fehlgeschlagen");
      expect(textbox()).toHaveValue("Bau das nach");
      expect(screen.getByRole("list", { name: "Anhänge" })).toBeInTheDocument();
      expect(screen.getByText("notes.md")).toBeInTheDocument();
      // And the message with its file is gone from the history again.
      expect(screen.queryByRole("log")).not.toBeInTheDocument();
    });

    it("lets the user take a file out before sending", async () => {
      mockStreamingFetch(["x"], { conversationId: "conv-1" });
      render(<Chat />);
      const user = userEvent.setup();
      await attach(user, NOTES());

      await user.click(screen.getByRole("button", { name: "„notes.md“ entfernen" }));
      await user.type(textbox(), "Nur Text");
      await user.click(screen.getByRole("button", { name: /Senden/ }));

      expect(sentBody().messages[0]).not.toHaveProperty("attachments");
    });

    it("says why a file was refused and still takes the others", async () => {
      render(<Chat />);
      const user = userEvent.setup({ applyAccept: false });

      await user.upload(screen.getByTestId("attachment-input"), [
        new File(["%PDF"], "report.pdf", { type: "application/pdf" }),
        NOTES(),
      ]);

      expect(await screen.findByRole("alert")).toHaveTextContent("„report.pdf“ nehme ich nicht an");
      expect(screen.getByText("notes.md")).toBeInTheDocument();
    });

    it("refuses a text file that is really binary", async () => {
      render(<Chat />);
      const user = userEvent.setup();

      await user.upload(
        screen.getByTestId("attachment-input"),
        new File(["abc\u0000def"], "data.txt", { type: "text/plain" })
      );

      expect(await screen.findByRole("alert")).toHaveTextContent("sieht nicht nach einer Textdatei aus");
      expect(screen.queryByRole("list", { name: "Anhänge" })).not.toBeInTheDocument();
    });

    describe("a message that already carries files", () => {
      const withFile = (id: string) => [
        {
          id,
          role: "user" as const,
          content: "Das ist mein Entwurf",
          attachments: [
            { id: "a1", name: "entwurf.md", kind: "text" as const, mediaType: "text/plain", sizeBytes: 900 },
          ],
        },
        { id: REPLY_ID, role: "assistant" as const, content: "Schön." },
      ];

      it("shows its files above the bubble", () => {
        render(<Chat initialMessages={withFile(USER_ID)} initialConversationId="conv-1" />);
        expect(within(screen.getByRole("log")).getByText("entwurf.md")).toBeInTheDocument();
      });

      it("keeps the files when the text is edited, handing the server the id to carry them over", async () => {
        mockStreamingFetch(["Neu."], { conversationId: "conv-1" });
        render(<Chat initialMessages={withFile(USER_ID)} initialConversationId="conv-1" />);
        const user = userEvent.setup();

        await user.click(screen.getByRole("button", { name: "Nachricht bearbeiten" }));
        const field = screen.getByRole("textbox", { name: "Nachricht bearbeiten" });
        await user.clear(field);
        await user.type(field, "Das ist mein neuer Entwurf");
        await user.click(screen.getByRole("button", { name: "Neu senden" }));

        await screen.findByText("Neu.");
        const body = sentBody();
        expect(body.inheritAttachmentsFrom).toBe(USER_ID);
        expect(body.supersededMessageIds).toEqual([USER_ID, REPLY_ID]);
        // The bytes are NOT sent again.
        expect(body.messages.at(-1)).not.toHaveProperty("attachments");
        // And the new version still shows the file.
        expect(within(screen.getByRole("log")).getByText("entwurf.md")).toBeInTheDocument();
      });

      // Without a real row id the file couldn't be moved to the new version and would be lost with the old one.
      it("offers no edit while the message's real id is not known yet", () => {
        render(<Chat initialMessages={withFile("client-side-id")} initialConversationId="conv-1" />);
        expect(screen.queryByRole("button", { name: "Nachricht bearbeiten" })).not.toBeInTheDocument();
      });

      it("still offers editing for a message without files, whatever its id", () => {
        render(
          <Chat
            initialMessages={[{ id: "client-side-id", role: "user", content: "Nur Text" }]}
            initialConversationId="conv-1"
          />
        );
        expect(screen.getByRole("button", { name: "Nachricht bearbeiten" })).toBeInTheDocument();
      });

      it("sends no inherit field when the edited message had no files", async () => {
        mockStreamingFetch(["Neu."], { conversationId: "conv-1" });
        render(
          <Chat
            initialMessages={[
              { id: USER_ID, role: "user", content: "Nur Text" },
              { id: REPLY_ID, role: "assistant", content: "Ok." },
            ]}
            initialConversationId="conv-1"
          />
        );
        const user = userEvent.setup();

        await user.click(screen.getByRole("button", { name: "Nachricht bearbeiten" }));
        const field = screen.getByRole("textbox", { name: "Nachricht bearbeiten" });
        await user.clear(field);
        await user.type(field, "Anderer Text");
        await user.click(screen.getByRole("button", { name: "Neu senden" }));

        await screen.findByText("Neu.");
        expect(sentBody()).not.toHaveProperty("inheritAttachmentsFrom");
      });
    });
  });
});
