import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tablesClient, type Row } from "@tests/support/supabase-tables";
import { SAVED_PROMPTS_LOAD_LIMIT } from "@/shared/lib/chat-limits";
import { mapSavedPromptRows } from "@/shared/lib/saved-prompts";
import { fmt } from "@/shared/i18n/format";
import { de } from "@/shared/i18n/messages/de";
import { SavedPromptList } from "./saved-prompt-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/shared/ui/toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
const captureError = vi.fn();
vi.mock("@/shared/lib/observability", () => ({ captureError: (...args: unknown[]) => captureError(...args) }));

let client: ReturnType<typeof tablesClient>;
vi.mock("@/shared/supabase/client", () => ({ createClient: () => ({ from: (table: string) => client.from(table) }) }));

const USER = "user-1";
const PROJECT = "p-1";
const PAGE = SAVED_PROMPTS_LOAD_LIMIT;
const name = (i: number) => `Prompt ${String(i).padStart(3, "0")}`;
// Several share one timestamp and stand in the table in reverse: only the second sort column keeps the pages apart.
const saved = (i: number, more: Row = {}): Row => ({
  id: `s-${String(i).padStart(3, "0")}`,
  created_at: new Date(Date.UTC(2026, 10, 30) - Math.floor(i / 7) * 60_000).toISOString(),
  outputs: { prompt: `Text ${i}`, title: name(i) },
  project_id: PROJECT,
  user_id: USER,
  ...more,
});
const foreign = [saved(900, { user_id: "user-2" }), saved(901, { project_id: "p-2" })];

/** Renders the list the way the pages do: the newest rows, and what they know about the rest. */
async function open(projectId?: string) {
  const mine = client.from("saved_prompts").select("id, created_at, outputs").eq("user_id", USER);
  const { data } = await (projectId ? mine.eq("project_id", projectId) : mine)
    .order("created_at", { ascending: false })
    .order("id")
    .limit(PAGE);
  client.reads.length = 0;
  const prompts = mapSavedPromptRows(data as Parameters<typeof mapSavedPromptRows>[0], "Ohne Titel");
  render(<SavedPromptList prompts={prompts} userId={USER} older={{ hasMore: true, rowsRead: PAGE, projectId }} />);
}

const shown = () => [...document.querySelectorAll("li h3")].map((title) => title.textContent);
const names = (total: number) => Array.from({ length: total }, (_, i) => name(i));
const button = () => screen.queryByText(de.common.loadMore);
async function load(length: number) {
  fireEvent.click(button()!);
  await waitFor(() => expect(shown()).toHaveLength(length));
}

beforeEach(() => captureError.mockClear());

describe("SavedPromptList: ältere Prompts", () => {
  it.each([PROJECT, undefined])("jeder Prompt ist über «Mehr laden» erreichbar (Projekt: %s)", async (projectId) => {
    const total = 2 * PAGE + 1;
    const others = projectId ? foreign : foreign.slice(0, 1);
    client = tablesClient({
      tables: { saved_prompts: [...others, ...Array.from({ length: total }, (_, i) => saved(i)).reverse()] },
    });
    await open(projectId);
    expect(screen.getByText(fmt(de.pages.results.newest, { count: PAGE }))).toBeInTheDocument();

    await load(2 * PAGE);
    await load(total);

    expect(shown()).toEqual(names(total));
    expect(button()).not.toBeInTheDocument();
    expect(screen.getByText(de.common.allLoaded)).toBeInTheDocument();
    expect(client.reads).toHaveLength(2);
    for (const read of client.reads) {
      expect(read.filters).toEqual([["eq", "user_id", USER], ...(projectId ? [["eq", "project_id", projectId]] : [])]);
    }
  }, 30_000);

  it("Zeilen ohne lesbaren Prompt lassen beim Nachladen nichts aus", async () => {
    const broken = new Set([3, 50, PAGE + 1, PAGE + 60]);
    const total = 2 * PAGE + 2;
    const rows = Array.from({ length: total }, (_, i) => saved(i, broken.has(i) ? { outputs: {} } : {}));
    client = tablesClient({ tables: { saved_prompts: rows } });
    await open();
    await load(2 * PAGE - 4);
    await load(total - 4);
    expect(shown()).toEqual(names(total).filter((_, i) => !broken.has(i)));
    expect(client.reads.map((read) => read.range)).toEqual([[PAGE, 2 * PAGE], [2 * PAGE, 3 * PAGE]]);
  }, 30_000);

  it("nach einem Lesefehler bleibt die Liste stehen, der nächste Versuch lädt nach", async () => {
    const tables = { saved_prompts: Array.from({ length: PAGE + 1 }, (_, i) => saved(i)) };
    client = tablesClient({ tables });
    await open();
    client = tablesClient({ tables, errors: { saved_prompts: "timeout" } });
    fireEvent.click(button()!);
    expect(await screen.findByText(de.common.loadMoreFailed)).toBeInTheDocument();
    expect(shown()).toHaveLength(PAGE);
    expect(captureError).toHaveBeenCalledWith("list.load_more_failed", { message: "timeout" });

    client = tablesClient({ tables });
    await load(PAGE + 1);
    expect(shown().at(-1)).toBe(name(PAGE));
  }, 30_000);
});
