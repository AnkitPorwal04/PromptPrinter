import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tablesClient, type Row } from "@tests/support/supabase-tables";
import { SAVED_PROMPTS_LOAD_LIMIT } from "@/shared/lib/chat-limits";
import { plural } from "@/shared/i18n/format";
import { de } from "@/shared/i18n/messages/de";
import SavedPromptsPage from "./page";

// The library of all saved prompts: only the own, from chats with and without a project, newest first, at most
// SAVED_PROMPTS_LOAD_LIMIT, and honestly labelled when there are more.
let client = tablesClient();
const list = vi.fn();

vi.mock("next/navigation", () => ({ redirect: vi.fn(), useSearchParams: () => new URLSearchParams() }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("@/server/supabase/server", () => ({ createClient: async () => client }));
vi.mock("@/server/session", () => ({ getSessionUser: async () => ({ id: "user-1" }) }));
vi.mock("@/server/i18n", async () => {
  const { de } = await import("@/shared/i18n/messages/de");
  return { getT: async () => de, getLocale: async () => "de" };
});
vi.mock("@/shared/motion/fade-in", () => ({ FadeIn: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/features/prompts/components/saved-prompt-list", () => ({
  SavedPromptList: (props: Record<string, unknown>) => {
    list(props);
    return <ul aria-label="Gespeicherte Prompts" />;
  },
}));

function saved(number: number, overrides: Row = {}): Row {
  return {
    id: `s-${number}`,
    user_id: "user-1",
    project_id: null,
    created_at: new Date(Date.UTC(2026, 0, 1, 0, number)).toISOString(),
    outputs: { prompt: `Prompt ${number}`, title: `Titel ${number}` },
    ...overrides,
  };
}

const prompts = () => (list.mock.lastCall?.[0] as { prompts: Record<string, unknown>[] }).prompts;

const openPage = (open?: string) => SavedPromptsPage({ searchParams: Promise.resolve({ open }) });

beforeEach(() => {
  list.mockClear();
  client = tablesClient();
});

describe("SavedPromptsPage", () => {
  it("zeigt nur eigene Prompts, neueste zuerst, jeder mit seinem Projekt", async () => {
    client = tablesClient({
      tables: {
        saved_prompts: [saved(1, { project_id: "p-1" }), saved(2), saved(3, { user_id: "user-2" })],
      },
    });

    render(await openPage());

    expect(prompts().map((p) => [p.id, p.title, p.content, p.projectId])).toEqual([
      ["s-2", "Titel 2", "Prompt 2", null],
      ["s-1", "Titel 1", "Prompt 1", "p-1"],
    ]);
    expect(list.mock.lastCall?.[0]).toMatchObject({ userId: "user-1" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(de.pages.savedPrompts.title);
    expect(screen.getByText(plural(de.pages.results.count, 2, "de"))).toBeInTheDocument();
  });

  it("zeigt ohne Prompts den Weg zum ersten Chat", async () => {
    render(await openPage());

    expect(screen.getByText(de.pages.results.noneTitle)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: de.pages.results.startFirst })).toHaveAttribute("href", "/chats/new");
    expect(list).not.toHaveBeenCalled();
  });

  it.each([
    [SAVED_PROMPTS_LOAD_LIMIT, false],
    [SAVED_PROMPTS_LOAD_LIMIT + 1, true],
  ])("nennt bei %i Prompts die ganze Zahl und sagt der Liste, ob welche fehlen: %s", async (total, capped) => {
    client = tablesClient({ tables: { saved_prompts: Array.from({ length: total }, (_, i) => saved(i)) } });

    render(await openPage());

    expect(prompts()).toHaveLength(SAVED_PROMPTS_LOAD_LIMIT);
    expect(screen.getByText(plural(de.pages.results.count, total, "de"))).toBeInTheDocument();
    expect(list.mock.lastCall?.[0]).toMatchObject({ older: { hasMore: capped, rowsRead: SAVED_PROMPTS_LOAD_LIMIT } });
    expect(client.reads[0].range).toEqual([0, SAVED_PROMPTS_LOAD_LIMIT]);
  });

  it("wirft bei einem Lesefehler, statt 'noch nichts gespeichert' zu zeigen", async () => {
    client = tablesClient({ errors: { saved_prompts: "timeout" } });
    await expect(openPage()).rejects.toThrow("database read failed: saved_prompts");
  });

  describe("mit ?open=<id> (#551)", () => {
    const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    // Number 0 is the oldest and lies just beyond the first page.
    const rows = (total: number, oldest: Row = {}) =>
      Array.from({ length: total }, (_, i) => saved(i, { id: uuid(i), ...(i === 0 ? oldest : {}) }));

    it("liefert einen älteren Prompt hinter den neuesten mit, ohne das Nachladen zu verschieben", async () => {
      client = tablesClient({ tables: { saved_prompts: rows(SAVED_PROMPTS_LOAD_LIMIT + 1, { project_id: "p-1" }) } });
      render(await openPage(uuid(0)));
      expect(prompts()).toHaveLength(SAVED_PROMPTS_LOAD_LIMIT + 1);
      expect(prompts().at(-1)).toMatchObject({ id: uuid(0), title: "Titel 0", projectId: "p-1" });
      expect(list.mock.lastCall?.[0]).toMatchObject({ older: { hasMore: true, rowsRead: SAVED_PROMPTS_LOAD_LIMIT } });
      expect(client.reads[1].filters).toEqual([["eq", "user_id", "user-1"], ["eq", "id", uuid(0)]]);
    });

    it("zeigt für einen fremden Prompt nur die eigene Liste", async () => {
      const foreign = saved(999, { id: uuid(999), user_id: "user-2" });
      client = tablesClient({ tables: { saved_prompts: [...rows(SAVED_PROMPTS_LOAD_LIMIT + 1), foreign] } });
      render(await openPage(uuid(999)));
      expect(prompts()).toHaveLength(SAVED_PROMPTS_LOAD_LIMIT);
    });

    it.each([
      ["schon in der Liste steht", SAVED_PROMPTS_LOAD_LIMIT + 1, uuid(5)],
      ["keine Kennung ist", SAVED_PROMPTS_LOAD_LIMIT + 1, "x,y"],
      ["in einer vollständigen Liste fehlt", 3, uuid(77)],
    ])("fragt nicht nach, wenn der Wert %s", async (_case, total, open) => {
      client = tablesClient({ tables: { saved_prompts: rows(total) } });
      render(await openPage(open));
      expect(client.reads).toHaveLength(1);
    });
  });
});
