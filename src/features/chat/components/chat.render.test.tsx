import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Chat } from "./chat";

// What must NOT be redrawn while writing and typing (#418): every piece of text redraws <Chat>, and every redrawn reply parses its
// Markdown from scratch. Counted at the building blocks the rows consist of: ReactMarkdown (one render is one parse), the "Export"
// icon under every reply and the attachments above every own question.

const seen = vi.hoisted(() => ({ parsed: [] as string[], replies: 0, questions: 0 }));

vi.mock("react-markdown", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-markdown")>();
  return {
    ...actual,
    default: (props: Parameters<typeof actual.default>[0]) => {
      seen.parsed.push(String(props.children));
      return createElement(actual.default, props);
    },
  };
});
vi.mock("lucide-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("lucide-react")>();
  return {
    ...actual,
    Download: (props: object) => {
      seen.replies++;
      return createElement(actual.Download, props);
    },
  };
});
vi.mock("./attachment-chips", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./attachment-chips")>();
  return {
    ...actual,
    MessageAttachments: (props: Parameters<typeof actual.MessageAttachments>[0]) => {
      seen.questions++;
      return createElement(actual.MessageAttachments, props);
    },
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/shared/ui/toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

const frame = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const encoder = new TextEncoder();

/** A stream the test feeds piece by piece. */
function openStream() {
  const handle: { controller?: ReadableStreamDefaultController<Uint8Array> } = {};
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (handle.controller = c) });
  const send = (event: string, data: unknown) =>
    act(async () => void handle.controller!.enqueue(encoder.encode(frame(event, data))));
  const close = () => act(async () => handle.controller!.close());
  return { response: { ok: true, body, json: async () => ({}) }, send, close };
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const file = (n: number) => ({ id: `a${n}`, name: `datei-${n}.md`, kind: "text" as const, mediaType: "text/plain", sizeBytes: 10 });
/** Three questions with a file and three replies with a code block; the last reply stands in the result panel. */
const history = [1, 3, 5].flatMap((n) => [
  { id: id(n), role: "user" as const, content: `Frage ${n}`, attachments: [file(n)] },
  { id: id(n + 1), role: "assistant" as const, content: `Alte Antwort ${n + 1}\n\n\`\`\`text\nPrompt ${n + 1}\n\`\`\`` },
]);
const oldParses = () => seen.parsed.filter((text) => text.startsWith("Alte Antwort"));
const reset = () => {
  seen.parsed.length = 0;
  seen.replies = 0;
  seen.questions = 0;
};

beforeEach(() => {
  vi.unstubAllGlobals();
  reset();
});
afterEach(() => vi.unstubAllGlobals());

describe("fertige Nachrichten bleiben stehen (#418)", () => {
  it("beim Streamen: kein Textstück zeichnet oder parst den Verlauf neu", async () => {
    const stream = openStream();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(stream.response));
    render(<Chat initialMessages={history} initialConversationId="c" />);
    // The counters really hang on the rows, otherwise a zero would prove nothing.
    expect(oldParses()).toHaveLength(3);
    expect(seen.replies).toBeGreaterThanOrEqual(3);
    expect(seen.questions).toBe(3);

    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox"), "Weiter");
    await user.click(screen.getByRole("button", { name: /Senden/ }));
    // Writing out runs through requestAnimationFrame; on a busy machine it takes longer.
    const written = (word: string) => screen.findByText(new RegExp(word), undefined, { timeout: 5000 });
    await stream.send("delta", { text: "Eins " });
    await written("Eins");
    reset();

    for (const word of ["Zwei", "Drei", "Vier"]) {
      await stream.send("delta", { text: `${word} ` });
      await written(word);
    }

    // Written: the reply in progress has been parsed again.
    expect(seen.parsed.some((text) => text.includes("Vier"))).toBe(true);
    expect(oldParses()).toEqual([]);
    expect(seen.replies).toBe(0);
    expect(seen.questions).toBe(0);

    await stream.send("done", { conversationId: "c" });
    await stream.close();
    await screen.findByRole("button", { name: /Senden/ });
  });

  it("beim Tippen im Eingabefeld: der Verlauf bleibt stehen", async () => {
    render(<Chat initialMessages={history} initialConversationId="c" />);
    reset();

    await userEvent.setup().type(screen.getByRole("textbox"), "Noch etwas");

    expect(screen.getByRole("textbox")).toHaveValue("Noch etwas");
    expect(seen.parsed).toEqual([]);
    expect(seen.replies).toBe(0);
    expect(seen.questions).toBe(0);
  });

  // The flip side of rows that stay put: their callbacks must still never see an old state.
  it("Bearbeiten an einer stehengebliebenen Frage ersetzt auch, was seither dazukam", async () => {
    const first = openStream();
    const second = openStream();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(first.response).mockResolvedValueOnce(second.response));
    render(<Chat initialMessages={history} initialConversationId="c" />);
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox"), "Dazugekommen");
    await user.click(screen.getByRole("button", { name: /Senden/ }));
    await first.send("meta", { conversationId: "c", userMessageId: id(7) });
    await first.send("delta", { text: "Neue Antwort" });
    await first.send("done", { conversationId: "c", assistantMessageId: id(8) });
    await first.close();
    await screen.findByRole("button", { name: /Senden/ });

    // The first question in the list; its row hasn't been rebuilt since loading.
    const log = screen.getByRole("log");
    await user.click(within(log).getAllByRole("button", { name: "Nachricht bearbeiten" })[0]);
    const field = screen.getByRole("textbox", { name: "Nachricht bearbeiten" });
    await user.clear(field);
    await user.type(field, "Erste Frage, neu");
    await user.click(screen.getByRole("button", { name: "Neu senden" }));

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    const sent = JSON.parse((fetch as ReturnType<typeof vi.fn>).mock.calls[1][1].body);
    expect(sent.supersededMessageIds).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map(id));
    expect(sent.messages).toHaveLength(1);
  });
});
