import { act, fireEvent, render, screen } from "@testing-library/react";
import { createClient as createRealClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tablesClient, type Row, type TablesClientOptions } from "@tests/support/supabase-tables";
import { LIST_LOAD_LIMIT, SAVED_PROMPTS_LOAD_LIMIT } from "@/shared/lib/chat-limits";
import { fmt } from "@/shared/i18n/format";
import { de } from "@/shared/i18n/messages/de";
import { en } from "@/shared/i18n/messages/en";
import { es } from "@/shared/i18n/messages/es";
import { fr } from "@/shared/i18n/messages/fr";
import { it as italian } from "@/shared/i18n/messages/it";
import { SEARCH_DELAY_MS } from "@/shell/hooks/use-palette-items";
import { CommandPalette } from "./command-palette";

// The list pages show the newest LIST_LOAD_LIMIT entries and send people to this search for the rest.

const push = vi.fn();
vi.mock("@/shared/ui/toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const captureError = vi.fn();
vi.mock("@/shared/lib/observability", () => ({ captureError: (...args: unknown[]) => captureError(...args) }));

let from: (table: string) => unknown;
const getSession = vi.fn<() => Promise<unknown>>();
vi.mock("@/shared/supabase/client", () => ({
  createClient: () => ({ auth: { getSession }, from: (table: string) => from(table) }),
}));

const USER = "user-1";
const session = { data: { session: { user: { id: USER } } } };

/** Higher numbers are older. */
const at = (age: number) => new Date(Date.UTC(2026, 10, 30) - age * 3_600_000).toISOString();
const chat = (age: number, title: string, more: Row = {}): Row => ({
  id: `c-${age}`,
  title,
  project_id: null,
  user_id: USER,
  updated_at: at(age),
  ...more,
});
const project = (age: number, name: string, more: Row = {}): Row => ({
  id: `p-${age}`,
  name,
  user_id: USER,
  updated_at: at(age),
  ...more,
});
const prompt = (age: number, title: string | null, more: Row = {}): Row => ({
  id: `s-${age}`,
  outputs: { prompt: `Geheimer Text ${age}`, ...(title === null ? {} : { title }) },
  user_id: USER,
  created_at: at(age),
  ...more,
});
/** As many newer entries as the palette reads on opening, so everything older is missing there. */
const NEWER = Array.from({ length: LIST_LOAD_LIMIT }, (_, i) => i);
const newerChats = NEWER.map((i) => chat(i, `Neuer Chat ${i}`));
const newerProjects = NEWER.map((i) => project(i, `Neues Projekt ${i}`));

function serve(options: TablesClientOptions) {
  const client = tablesClient(options);
  from = client.from;
  return client;
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const type = (value: string) => fireEvent.change(screen.getByRole("textbox"), { target: { value } });
const row = (name: string) => screen.queryByRole("button", { name });
/** The labels of all rows that are neither a page nor an action. */
const hits = (labels: string[]) => labels.filter((label) => row(label));
/** The labels of all rows, from top to bottom. */
const shown = () => screen.getAllByRole("button").map((button) => button.textContent);
const marked = () => document.querySelector('[data-active="true"]')?.textContent;
const pressEnter = () => fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });

async function openPalette() {
  render(<CommandPalette open onClose={() => {}} />);
  await wait(0);
}

async function search(value: string) {
  type(value);
  await wait(SEARCH_DELAY_MS);
}

beforeEach(() => {
  vi.useFakeTimers();
  push.mockClear();
  captureError.mockClear();
  getSession.mockReset().mockResolvedValue(session);
  serve({});
});

afterEach(() => {
  vi.useRealTimers();
});

describe("CommandPalette: Einträge jenseits der neuesten 100", () => {
  it("findet den ältesten von 101 Chats über den Titel und öffnet ihn", async () => {
    serve({ tables: { conversations: [...newerChats, chat(100, "Rezept für Birchermüesli")] } });
    await openPalette();
    expect(row("Neuer Chat 99")).toBeInTheDocument();
    expect(row("Rezept für Birchermüesli")).not.toBeInTheDocument();

    await search("birchermü");

    fireEvent.click(row("Rezept für Birchermüesli")!);
    expect(push).toHaveBeenCalledWith("/chats/c-100");
  });

  it("findet das älteste von 101 Projekten über den Namen und öffnet es", async () => {
    serve({ tables: { projects: [...newerProjects, project(100, "Vereinsfest")] } });
    await openPalette();
    expect(row("Neues Projekt 99")).toBeInTheDocument();
    expect(row("Vereinsfest")).not.toBeInTheDocument();

    await search("  VEREINS ");

    fireEvent.click(row("Vereinsfest")!);
    expect(push).toHaveBeenCalledWith("/projects/p-100");
  });

  it("öffnet einen alten Projekt-Chat unter seinem Projekt", async () => {
    serve({ tables: { conversations: [...newerChats, chat(100, "Einladung", { project_id: "p-7" })] } });
    await openPalette();
    await search("einladung");
    fireEvent.click(row("Einladung")!);
    expect(push).toHaveBeenCalledWith("/projects/p-7/chats/c-100");
  });

  it("jede Abfrage grenzt auf das eigene Konto ein, fremde Einträge erscheinen nicht", async () => {
    const client = serve({
      tables: {
        conversations: [...newerChats, chat(100, "Geheim eigen"), chat(101, "Geheim fremd", { user_id: "user-2" })],
        projects: [...newerProjects, project(100, "Geheimplan"), project(101, "Geheimplan fremd", { user_id: "user-2" })],
        saved_prompts: [prompt(0, "Geheimrezept"), prompt(1, "Geheimrezept fremd", { user_id: "user-2" })],
      },
    });
    await openPalette();
    await search("geheim");

    const own = ["Geheim eigen", "Geheimplan", "Geheimrezept"];
    expect(hits([...own, "Geheim fremd", "Geheimplan fremd", "Geheimrezept fremd"])).toEqual(own);
    const tables = ["projects", "conversations", "saved_prompts"];
    expect(client.reads.map((read) => read.table)).toEqual([...tables, ...tables]);
    for (const read of client.reads) {
      expect(read.filters).toContainEqual(["eq", "user_id", USER]);
      expect(read.limit).toBe(read.table === "saved_prompts" ? SAVED_PROMPTS_LOAD_LIMIT : LIST_LOAD_LIMIT);
    }
  });

  it("fragt ohne Sitzung nichts ab", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    const client = serve({ tables: { conversations: newerChats } });
    await openPalette();
    await search("nirgends");
    expect(client.reads).toHaveLength(0);
    expect(screen.getByRole("status")).toHaveTextContent(de.palette.searchFailed);
  });
});

describe("CommandPalette: gespeicherte Prompts (#551)", () => {
  it("findet einen Prompt über einen Teil des Titels unter eigener Überschrift und öffnet genau ihn", async () => {
    serve({ tables: { saved_prompts: [prompt(0, "Mahnung an den Vermieter"), prompt(1, "Rede zum Jubiläum")] } });
    await openPalette();
    type("vermieter");
    expect(screen.getByText(de.palette.groupPrompts)).toBeInTheDocument();
    expect(shown()).toEqual(["Mahnung an den Vermieter"]);
    pressEnter();
    expect(push).toHaveBeenCalledWith("/prompts?open=s-0");
  });

  it("findet auch einen, der älter ist als die beim Öffnen gelesenen", async () => {
    const newer = Array.from({ length: SAVED_PROMPTS_LOAD_LIMIT }, (_, i) => prompt(i, `Neuer Prompt ${i}`));
    serve({ tables: { saved_prompts: [...newer, prompt(900, "Rede zum Jubiläum")] } });
    await openPalette();
    expect(row("Rede zum Jubiläum")).not.toBeInTheDocument();
    await search("jubiläum");
    fireEvent.click(row("Rede zum Jubiläum")!);
    expect(push).toHaveBeenCalledWith("/prompts?open=s-900");
  });

  it("lädt nur Kennung und Titel, nie den Text, und sucht auch nicht darin", async () => {
    const client = serve({ tables: { saved_prompts: [prompt(0, "Mahnung")] } });
    await openPalette();
    await search("geheimer text");
    const reads = client.reads.filter((read) => read.table === "saved_prompts");
    expect(reads.map((read) => read.columns)).toEqual(Array(2).fill("id, title:outputs->>title"));
    expect(row("Mahnung")).not.toBeInTheDocument();
  });

  it("nennt einen Prompt ohne Titel wie seine Seite", async () => {
    serve({ tables: { saved_prompts: [prompt(0, null)] } });
    await openPalette();
    expect(row(de.prompts.fallbackTitle)).toBeInTheDocument();
  });

  it("zeigt Chats und Projekte, wenn nur die Prompts nicht zu lesen sind", async () => {
    serve({ tables: { conversations: [chat(0, "Reiseplan")] }, errors: { saved_prompts: "timeout" } });
    await openPalette();
    expect(row("Reiseplan")).toBeInTheDocument();
    expect(captureError).toHaveBeenCalledWith("palette.load_failed", { message: "timeout" });
  });
});

describe("CommandPalette: der Hinweis unter den Listen", () => {
  // The oldest entry of each list whose note may point to the search.
  const lists = {
    chats: { tables: { conversations: [...newerChats, chat(100, "Ganz alter Eintrag")] } },
    projects: { tables: { projects: [...newerProjects, project(100, "Ganz alter Eintrag")] } },
  };
  const messages = { de, en, es, fr, it: italian };
  const notes = Object.entries(messages).flatMap(([locale, { pages }]) =>
    Object.entries(pages).flatMap(([page, texts]) =>
      "truncated" in texts && typeof texts.truncated === "string" && texts.truncated.includes("⌘K") ? [[locale, page]] : []
    )
  );

  it("steht in allen fünf Sprachen bei denselben Listen", () => {
    expect(notes).toEqual(Object.keys(messages).flatMap((locale) => [[locale, "chats"], [locale, "projects"]]));
  });

  it.each(notes)("%s, %s: verspricht die Suche nur, weil sie den ältesten Eintrag findet", async (_locale, page) => {
    serve(lists[page as keyof typeof lists]);
    await openPalette();
    expect(row("Ganz alter Eintrag")).not.toBeInTheDocument();
    await search("ganz alter");
    expect(row("Ganz alter Eintrag")).toBeInTheDocument();
  });
});

describe("CommandPalette: der Suchtext bleibt ein Wert", () => {
  // Each title next to one that only a wildcard or a cut-off filter would find.
  const titles = ["Rabatt 50% heute", "Rabatt 50 heute", "a_b", "axb", "eins, zwei", "eins", "Plan (alt)", "Plan alt", "x*y", "xzy", "c\\d", "cd"];
  const needles: [string, string, string][] = [
    ["50%", "%50\\%%", "Rabatt 50% heute"],
    ["a_b", "%a\\_b%", "a_b"],
    ["eins, zwei", "%eins, zwei%", "eins, zwei"],
    ["(alt)", "%(alt)%", "Plan (alt)"],
    ["x*y", "%x_y%", "x*y"],
    ["c\\d", "%c\\\\d%", "c\\d"],
  ];

  it.each(needles)("%s: findet nur den wörtlichen Titel", async (needle, pattern, title) => {
    const client = serve({
      tables: { conversations: [...newerChats, ...titles.map((text, i) => chat(LIST_LOAD_LIMIT + i, text))] },
    });
    await openPalette();
    await search(needle);

    expect(hits(titles)).toEqual([title]);
    expect(client.reads.slice(3).map((read) => read.filters)).toEqual([
      [["eq", "user_id", USER], ["ilike", "name", pattern]],
      [["eq", "user_id", USER], ["ilike", "title", pattern]],
      [["eq", "user_id", USER], ["ilike", "outputs->>title", pattern]],
    ]);
  });

  // The real client library builds the address here: this is what the database receives.
  it.each([...needles, ["a,user_id.neq.x)", "%a,user\\_id.neq.x)%", ""]])(
    "%s: ändert an der Anfrage nur den Wert des Musters",
    async (needle, pattern) => {
      const requests: URL[] = [];
      const real = createRealClient("https://example.supabase.co", "anon", {
        global: {
          fetch: async (input) => {
            requests.push(new URL(String(input)));
            return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
          },
        },
      });
      from = (table) => real.from(table);
      await openPalette();
      await search(needle);

      const searches = requests.slice(3).map((url) => Object.fromEntries(url.searchParams));
      const limit = (usual: number) => String(needle.includes("*") ? 500 : usual);
      const own = { user_id: `eq.${USER}` };
      const rest = { ...own, order: "updated_at.desc", limit: limit(LIST_LOAD_LIMIT) };
      expect(requests.slice(3).map((url) => [...url.searchParams].length)).toEqual([5, 5, 5]);
      expect(searches).toEqual([
        { select: "id,name", name: `ilike.${pattern}`, ...rest },
        { select: "id,title,project_id", title: `ilike.${pattern}`, ...rest },
        {
          select: "id,title:outputs->>title",
          "outputs->>title": `ilike.${pattern}`,
          ...own,
          order: "created_at.desc",
          limit: limit(SAVED_PROMPTS_LOAD_LIMIT),
        },
      ]);
    }
  );

  it("liest bei einem Stern mehr Zeilen, weil die Datenbank ihn als beliebiges Zeichen nimmt", async () => {
    const similar = Array.from({ length: LIST_LOAD_LIMIT + 20 }, (_, i) => chat(LIST_LOAD_LIMIT + i, `x${i % 10}y ${i}`));
    serve({ tables: { conversations: [...newerChats, ...similar, chat(900, "x*y ganz hinten")] } });
    await openPalette();
    await search("x*y");
    expect(row("x*y ganz hinten")).toBeInTheDocument();
    expect(row("x0y 0")).not.toBeInTheDocument();
  });

  it("nimmt aus einem eingefügten Text, was die Datenbank ablehnt, und kürzt ihn", async () => {
    const client = serve({});
    await openPalette();
    await search(`a\u0000b${"c".repeat(300)}`);
    const pattern = String(client.reads[4].filters[1][2]);
    expect(pattern).not.toContain("\u0000");
    expect(pattern.length).toBeLessThanOrEqual(202);
  });
});

describe("CommandPalette: Ablauf der Suche", () => {
  it("fragt erst nach einer Pause, und nur nach dem letzten Stand", async () => {
    const client = serve({});
    await openPalette();
    for (const value of ["p", "pl", "pla"]) {
      type(value);
      await wait(SEARCH_DELAY_MS - 1);
    }
    expect(client.reads).toHaveLength(3);
    expect(screen.getByRole("status")).toHaveTextContent(de.palette.searching);

    await wait(1);
    expect(client.reads).toHaveLength(6);
    expect(client.reads[4].filters[1]).toEqual(["ilike", "title", "%pla%"]);
    expect(screen.getByRole("status")).toHaveTextContent(fmt(de.palette.noResults, { query: "pla" }));
  });

  it("sagt bei einem Fehler nicht «keine Treffer», und behält die Treffer, die da sind", async () => {
    serve({ tables: { conversations: newerChats } });
    await openPalette();
    serve({ errors: { conversations: "timeout" } });

    await search("nirgends");
    expect(screen.getByRole("status")).toHaveTextContent(de.palette.searchFailed);
    expect(captureError).toHaveBeenCalledWith("palette.search_failed", { message: "timeout" });

    await search("Neuer Chat 42");
    expect(row("Neuer Chat 42")).toBeInTheDocument();
  });

  it("zeigt die Projekte, wenn nur die Chats nicht zu lesen sind", async () => {
    serve({ tables: { projects: [...newerProjects, project(100, "Vereinsfest")] }, errors: { conversations: "timeout" } });
    await openPalette();
    await search("vereinsfest");
    expect(row("Vereinsfest")).toBeInTheDocument();
  });

  it("eine veraltete Antwort überschreibt die neuere nicht", async () => {
    serve({ tables: { conversations: [...newerChats, chat(100, "Birne"), chat(101, "Birchermüesli")] } });
    await openPalette();
    let answerFirst!: (value: unknown) => void;
    getSession.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)));
    await search("birn");
    await search("birc");
    expect(row("Birchermüesli")).toBeInTheDocument();

    await act(async () => answerFirst(session));
    await wait(0);
    expect(row("Birchermüesli")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("ein später Treffer darüber verschiebt nicht, was Enter öffnet", async () => {
    serve({
      tables: { conversations: [...newerChats, chat(100, "Umzug alt")], projects: [project(0, "Umzug neu")] },
    });
    await openPalette();
    type("umzug");
    expect(row("Umzug neu")).toHaveAttribute("data-active", "true");

    await wait(SEARCH_DELAY_MS);
    expect(row("Umzug alt")).toHaveAttribute("data-active", "false");
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(push).toHaveBeenCalledWith("/projects/p-0");
  });

  it("nimmt den späten Treffer, wenn es der einzige ist, und zeigt jeden nur einmal", async () => {
    serve({ tables: { conversations: [...newerChats, chat(100, "Neuer Chat 7, alt")] } });
    await openPalette();
    await search("neuer chat 7");
    expect(screen.getAllByRole("button", { name: "Neuer Chat 7" })).toHaveLength(1);
    await search("7, alt");
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(push).toHaveBeenCalledWith("/chats/c-100");
  });
});

describe("CommandPalette: Tippfehler und Reihenfolge (#552)", () => {
  it.each([
    ["promt", "Prompt"],
    ["uebersicht", "Übersicht"],
    ["ubersicht", "Übersicht"],
    ["cafe", "café"],
  ])("%s findet %s", async (needle, title) => {
    serve({ tables: { conversations: [chat(0, "Etwas anderes"), chat(1, title)] } });
    await openPalette();
    type(needle);
    expect(row("Etwas anderes")).not.toBeInTheDocument();
    fireEvent.click(row(title)!);
    expect(push).toHaveBeenCalledWith("/chats/c-1");
  });

  it("stellt bessere Treffer nach oben, bei Gleichstand den neueren", async () => {
    const titles = ["Rezxpt", "Backrezept", "Rezepte", "Rezept neu", "Rezept alt"];
    serve({ tables: { conversations: titles.map((title, i) => chat(i, title)) } });
    await openPalette();
    type("rezept");
    expect(shown()).toEqual(["Rezept neu", "Rezept alt", "Rezepte", "Backrezept", "Rezxpt"]);
    expect(marked()).toBe("Rezept neu");
  });

  it("beginnt mit der Gruppe des besten Treffers und nennt jede Gruppe einmal", async () => {
    serve({
      tables: {
        conversations: [chat(0, "Rezxpt"), chat(1, "Rezepte")],
        projects: [project(0, "Rezept"), project(1, "Backrezept")],
      },
    });
    await openPalette();
    type("rezept");
    expect(shown()).toEqual(["Rezept", "Backrezept", "Rezepte", "Rezxpt"]);
    expect(screen.getAllByText(de.palette.groupProjects)).toHaveLength(1);
    expect(screen.getAllByText(de.palette.groupChats)).toHaveLength(1);
  });

  it("behält den alten Treffer, wenn ein Tippfehler dazukommt", async () => {
    serve({
      tables: {
        conversations: [...newerChats, chat(100, "Rezept aus dem Frühling")],
        projects: [...newerProjects, project(100, "Rezeptsammlung")],
      },
    });
    await openPalette();
    await search("reze");
    expect(shown()).toEqual(["Rezept aus dem Frühling", "Rezeptsammlung"]);
    await search("rezpet");
    expect(shown()).toEqual(["Rezept aus dem Frühling", "Rezeptsammlung"]);
  });

  it("ein besserer später Treffer steht oben, Enter öffnet weiter den ersten von vorhin", async () => {
    serve({ tables: { conversations: [...newerChats.slice(1), chat(0, "Rezxpt"), chat(100, "Rezept")] } });
    await openPalette();
    type("rezept");
    expect(marked()).toBe("Rezxpt");
    await wait(SEARCH_DELAY_MS);
    expect(shown()).toEqual(["Rezept", "Rezxpt"]);
    expect(marked()).toBe("Rezxpt");
    pressEnter();
    expect(push).toHaveBeenCalledWith("/chats/c-0");
  });

  it("auch die Liste vom Öffnen verschiebt nicht, was Enter öffnet, wenn sie erst nach dem Tippen kommt", async () => {
    let answer!: (value: unknown) => void;
    getSession.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    serve({ tables: { conversations: [chat(0, "Einstell")] } });
    await openPalette();
    type("einstell");
    expect(marked()).toContain(de.nav.settings);

    await act(async () => answer(session));
    await wait(0);
    expect(shown()[0]).toBe("Einstell");
    pressEnter();
    expect(push).toHaveBeenCalledWith("/settings");
  });

  it("nach dem nächsten Zeichen gilt wieder der beste Treffer", async () => {
    serve({ tables: { conversations: [...newerChats.slice(1), chat(0, "Rezxpt"), chat(100, "Rezept")] } });
    await openPalette();
    await search("rezep");
    type("rezept");
    expect(marked()).toBe("Rezept");
  });
});
