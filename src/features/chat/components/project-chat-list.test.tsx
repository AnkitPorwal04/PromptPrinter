import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tablesClient, type Row } from "@tests/support/supabase-tables";
import { okWrite } from "@tests/support/supabase-query";
import { LIST_LOAD_LIMIT } from "@/shared/lib/chat-limits";
import { fmt } from "@/shared/i18n/format";
import { de } from "@/shared/i18n/messages/de";
import { toChatListItem, type ChatListRow } from "@/features/chat/lib/chat-list-item";
import { ProjectChatList } from "./project-chat-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/shared/ui/toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/features/chat/components/move-to-project", () => ({ MoveToProjectButton: () => null }));
vi.mock("@/shared/lib/attachment-storage", () => ({
  attachmentPathsOfConversation: async () => [],
  removeAttachmentObjects: async () => {},
}));
const captureError = vi.fn();
vi.mock("@/shared/lib/observability", () => ({ captureError: (...args: unknown[]) => captureError(...args) }));

let client: ReturnType<typeof tablesClient>;
/** Holds an answer back until the test lets it through. */
let gate: Promise<void> | null = null;
const write = { update: vi.fn(() => okWrite()), delete: vi.fn(() => okWrite()) };
vi.mock("@/shared/supabase/client", () => ({
  createClient: () => ({
    from: (table: string) => {
      const query = client.from(table);
      const range = query.range;
      return Object.assign(query, write, {
        range: async (first: number, last: number): Promise<unknown> => {
          await gate;
          return await range(first, last);
        },
      });
    },
  }),
}));

const USER = "user-1";
const PROJECT = "p-1";
// Several share one timestamp and stand in the table in reverse: only the second sort column keeps the pages apart.
const chat = (i: number, more: Row = {}): Row => ({
  id: `c-${String(i).padStart(3, "0")}`,
  title: `Chat ${i}`,
  updated_at: new Date(Date.UTC(2026, 10, 30) - Math.floor(i / 7) * 60_000).toISOString(),
  messages: [{ count: 1 }],
  user_id: USER,
  project_id: PROJECT,
  ...more,
});
const chats = (total: number) => Array.from({ length: total }, (_, i) => chat(i)).reverse();
const foreign = [chat(900, { user_id: "user-2" }), chat(901, { project_id: "p-2" })];

/** What the page hands over: the newest rows in the order of the database. */
async function firstPage() {
  const { data } = await client
    .from("conversations")
    .select("id, title, updated_at, messages(count)")
    .eq("user_id", USER)
    .eq("project_id", PROJECT)
    .order("updated_at", { ascending: false })
    .order("id")
    .limit(LIST_LOAD_LIMIT);
  client.reads.length = 0;
  return (data as ChatListRow[]).map(toChatListItem);
}

const list = (first: Awaited<ReturnType<typeof firstPage>>, hasMore = true) => (
  <ProjectChatList chats={first} hasMore={hasMore} userId={USER} projectId={PROJECT} />
);
const shown = () => [...document.querySelectorAll("a")].map((a) => a.getAttribute("href")!.split("/").at(-1));
const ids = (total: number) => Array.from({ length: total }, (_, i) => `c-${String(i).padStart(3, "0")}`);
const button = () => screen.queryByRole("button", { name: de.common.loadMore });
const load = async (length: number) => {
  await userEvent.click(button()!);
  await waitFor(() => expect(shown()).toHaveLength(length));
};

beforeEach(() => {
  captureError.mockClear();
  gate = null;
});

describe("ProjectChatList", () => {
  it("jeder von 250 Chats ist über «Mehr laden» erreichbar, einmal und in der Reihenfolge", async () => {
    client = tablesClient({ tables: { conversations: [...foreign, ...chats(250)] } });
    render(list(await firstPage()));
    expect(screen.getByRole("status")).toHaveTextContent(fmt(de.pages.workspace.truncated, { count: 100 }));

    await load(200);
    expect(screen.getByRole("status")).toHaveTextContent(fmt(de.pages.workspace.truncated, { count: 200 }));
    await load(250);

    expect(shown()).toEqual(ids(250));
    expect(button()).not.toBeInTheDocument();
    // The button is gone, the focus stays at the end of the list.
    expect(screen.getByRole("status")).toHaveTextContent(de.common.allLoaded);
    expect(screen.getByRole("status")).toHaveFocus();
    expect(client.reads).toHaveLength(2);
    for (const read of client.reads) {
      expect(read.filters).toContainEqual(["eq", "user_id", USER]);
      expect(read.filters).toContainEqual(["eq", "project_id", PROJECT]);
    }
  });

  it("zeigt ohne weitere Chats weder Knopf noch Hinweis", async () => {
    client = tablesClient({ tables: { conversations: chats(3) } });
    render(list(await firstPage(), false));
    expect(shown()).toHaveLength(3);
    expect(button()).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("nach einem Lesefehler bleibt die Liste stehen, der nächste Versuch lädt nach", async () => {
    const tables = { conversations: chats(101) };
    client = tablesClient({ tables });
    const first = await firstPage();
    client = tablesClient({ tables, errors: { conversations: "timeout" } });
    render(list(first));

    await userEvent.click(button()!);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(de.common.loadMoreFailed));
    expect(shown()).toHaveLength(100);
    expect(captureError).toHaveBeenCalledWith("list.load_more_failed", { message: "timeout" });

    client = tablesClient({ tables });
    await load(101);
    expect(shown().at(-1)).toBe("c-100");
  });

  it("ein zweiter Klick während des Ladens fragt nicht noch einmal", async () => {
    client = tablesClient({ tables: { conversations: chats(250) } });
    render(list(await firstPage()));
    let open!: () => void;
    gate = new Promise((resolve) => (open = resolve));
    fireEvent.click(button()!);
    fireEvent.click(screen.getByRole("button", { name: de.common.loading }));
    await act(async () => open());
    await waitFor(() => expect(shown()).toHaveLength(200));
    expect(client.reads).toHaveLength(1);
  });

  it("ein inzwischen hinzugekommener Chat verdoppelt keine Zeile und lässt keine aus", async () => {
    client = tablesClient({ tables: { conversations: chats(150) } });
    const first = await firstPage();
    client = tablesClient({
      tables: { conversations: [chat(500, { updated_at: "2026-12-24T00:00:00.000Z" }), ...chats(150)] },
    });
    render(list(first));
    await load(150);
    expect(shown()).toEqual(ids(150));
  });

  it("behält beim Neuladen der Seite, was schon nachgeladen ist", async () => {
    client = tablesClient({ tables: { conversations: chats(120) } });
    const first = await firstPage();
    const { rerender } = render(list(first));
    await load(120);

    // The server delivers the first page anew: a renamed old chat moved up, the last row slipped out of the page.
    const moved = { id: "c-110", title: "Umbenannt", updatedAt: "2026-12-24T00:00:00.000Z", messageCount: 1 };
    rerender(list([moved, ...first.slice(0, -1)]));
    expect([...shown()].sort()).toEqual(ids(120));
    expect(shown()[0]).toBe("c-110");
    expect(screen.getAllByText("Umbenannt")).toHaveLength(1);
  });

  it("Umbenennen und Löschen wirken auch in einer nachgeladenen Zeile", async () => {
    client = tablesClient({ tables: { conversations: chats(101) } });
    render(list(await firstPage()));
    await load(101);
    const label = (text: string, title: string) => screen.getByRole("button", { name: fmt(text, { title }) });

    fireEvent.click(label(de.chat.renameLabel, "Chat 100"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Neuer Name" } });
    fireEvent.click(screen.getByRole("button", { name: de.chat.saveTitle }));
    await waitFor(() => expect(screen.getByText("Neuer Name")).toBeInTheDocument());
    expect(write.update).toHaveBeenCalledWith({ title: "Neuer Name" });

    fireEvent.click(label(de.chat.deleteLabel, "Neuer Name"));
    fireEvent.click(screen.getByRole("button", { name: de.common.delete }));
    // A row asking for confirmation has no link either, so the text is what counts.
    await waitFor(() => expect(screen.queryByText(/Neuer Name/)).not.toBeInTheDocument());
    expect(shown()).toEqual(ids(100));
  });
});
