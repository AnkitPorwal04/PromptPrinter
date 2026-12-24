import { useEffect } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tablesClient, type Row } from "@tests/support/supabase-tables";
import { openPromptHref } from "@/shared/lib/open-prompt";
import { SAVED_PROMPTS_LOAD_LIMIT } from "@/shared/lib/chat-limits";
import { de } from "@/shared/i18n/messages/de";
import type { ListedPrompt } from "./saved-prompt-list";
import { SavedPromptLibrary } from "./saved-prompt-library";

// `/prompts?open=<id>` (#551): the card unfolds, comes into view and takes the focus, also when the page is already open.

let address = "/prompts";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URL(address, "https://example.test").searchParams,
}));
vi.mock("@/shared/ui/toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

let client = tablesClient();
vi.mock("@/shared/supabase/client", () => ({ createClient: () => ({ from: (table: string) => client.from(table) }) }));

const createdAt = (age: number) => new Date(Date.UTC(2026, 10, 30) - age * 60_000).toISOString();
const prompt = (age: number): ListedPrompt => ({
  id: `s-${age}`,
  title: `Titel ${age}`,
  content: `Text ${age}`,
  createdAt: createdAt(age),
});

const title = (age: number) => screen.getByRole("button", { name: `Titel ${age}` });
const opened = () => screen.queryAllByRole("button", { expanded: true }).map((button) => button.textContent);
const shown = () => [...document.querySelectorAll("li h3")].map((heading) => heading.textContent);

type Props = Partial<Parameters<typeof SavedPromptLibrary>[0]>;

// Next hears of a changed address only once its router, which stands above the page, has run its own effect.
let routerListens = false;
function Router({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    routerListens = true;
  }, []);
  return children;
}
const ui = (props: Props) => (
  <Router>
    <SavedPromptLibrary prompts={[prompt(0), prompt(1), prompt(2)]} userId="user-1" {...props} />
  </Router>
);
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)));

/** The page like Next: the address changes, then the tree renders anew. */
async function visit(to: string, props: Props = {}, view?: ReturnType<typeof render>) {
  address = to;
  const result = view ?? render(ui(props));
  if (view) view.rerender(ui(props));
  await settle();
  // The list takes the id out of the address, Next renders again for that.
  result.rerender(ui(props));
  await settle();
  return result;
}

const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");

beforeEach(() => {
  client = tablesClient();
  routerListens = false;
  scrolled.mockClear();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })));
  vi.spyOn(window.history, "replaceState").mockImplementation((_state, _title, url) => {
    if (routerListens) address = String(url);
  });
});

describe("SavedPromptLibrary", () => {
  it("lässt ohne Wunsch alle Karten zu und den Fokus in Ruhe", async () => {
    await visit("/prompts");
    expect(opened()).toEqual([]);
    expect(scrolled).not.toHaveBeenCalled();
    expect(document.body).toHaveFocus();
  });

  it("klappt genau den gewünschten Prompt auf, holt ihn ins Bild und räumt die Adresse auf", async () => {
    await visit(openPromptHref("s-1"));
    expect(opened()).toEqual(["Titel 1"]);
    expect(scrolled.mock.contexts).toEqual([title(1)]);
    expect(title(1)).toHaveFocus();
    expect(address).toBe("/prompts");
  });

  it("öffnet denselben Prompt ein zweites Mal, nachdem er zugeklappt wurde", async () => {
    const view = await visit(openPromptHref("s-1"));
    fireEvent.click(title(1));
    expect(opened()).toEqual([]);
    await visit(openPromptHref("s-1"), {}, view);
    expect(opened()).toEqual(["Titel 1"]);
  });

  it("nimmt einen Prompt auf, der in der offenen Liste noch fehlt, an seinem Platz", async () => {
    const view = await visit("/prompts", { prompts: [prompt(1), prompt(2)] });
    await visit(openPromptHref("s-0"), { prompts: [prompt(0), prompt(1), prompt(2)] }, view);
    expect(shown()).toEqual(["Titel 0", "Titel 1", "Titel 2"]);
    expect(opened()).toEqual(["Titel 0"]);
  });

  it("zeigt bei einer unbekannten Kennung einfach die Liste", async () => {
    await visit(openPromptHref("weg"));
    expect(shown()).toHaveLength(3);
    expect(opened()).toEqual([]);
  });

  it.each(["beim Laden der Seite", "in der offenen Liste"])(
    "ein älterer Prompt, %s geöffnet, lässt beim Nachladen nichts aus und steht nur einmal da",
    async (when) => {
      const total = SAVED_PROMPTS_LOAD_LIMIT + 3;
      const ages = Array.from({ length: total }, (_, age) => age);
      const stored = ages.map((age): Row => ({
        id: `s-${age}`,
        user_id: "user-1",
        project_id: null,
        created_at: createdAt(age),
        outputs: { prompt: `Text ${age}`, title: `Titel ${age}` },
      }));
      client = tablesClient({ tables: { saved_prompts: stored } });
      const firstPage = ages.slice(0, SAVED_PROMPTS_LOAD_LIMIT).map(prompt);
      const older = { hasMore: true, rowsRead: firstPage.length };
      const asked = total - 1;
      const withAsked = { prompts: [...firstPage, prompt(asked)], older };

      const view = when === "beim Laden der Seite" ? undefined : await visit("/prompts", { prompts: firstPage, older });
      await visit(openPromptHref(`s-${asked}`), withAsked, view);
      expect(opened()).toEqual([`Titel ${asked}`]);

      fireEvent.click(screen.getByText(de.common.loadMore));
      await waitFor(() => expect(shown()).toEqual(ages.map((age) => `Titel ${age}`)));
      expect(opened()).toEqual([`Titel ${asked}`]);
    },
    30_000
  );
});
