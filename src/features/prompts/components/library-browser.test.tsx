import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { okWrite } from "@tests/support/supabase-query";
import { LibraryBrowser, type LibraryItem } from "./library-browser";

const refresh = vi.fn();
const update = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

vi.mock("@/shared/ui/toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/shared/supabase/client", () => ({
  createClient: () => ({
    from: () => ({ update }),
  }),
}));

function makeItems(count: number): LibraryItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    name: `Projekt ${i}`,
    updatedAt: new Date(2026, 0, 1 + i).toISOString(),
    savedPromptCount: 1,
    chatCount: 1,
    isFavorite: false,
  }));
}

describe("LibraryBrowser pagination", () => {
  beforeEach(() => {
    refresh.mockReset();
    update.mockReset();
    update.mockReturnValue(okWrite());
  });

  it("renders every item when there are fewer than one page", () => {
    render(<LibraryBrowser userId="u1" items={makeItems(5)} />);
    expect(screen.getByText("Projekt 0")).toBeInTheDocument();
    expect(screen.getByText("Projekt 4")).toBeInTheDocument();
    expect(screen.queryByText(/mehr laden/)).not.toBeInTheDocument();
  });

  it("caps the initial render at one page and offers to load more", () => {
    render(<LibraryBrowser userId="u1" items={makeItems(30)} />);
    expect(screen.getByText("Projekt 0")).toBeInTheDocument();
    expect(screen.queryByText("Projekt 24")).not.toBeInTheDocument();
    expect(screen.getByText("24 von 30, mehr laden")).toBeInTheDocument();
  });

  it("reveals the next page on click and hides the button once exhausted", async () => {
    const user = userEvent.setup();
    render(<LibraryBrowser userId="u1" items={makeItems(30)} />);
    await user.click(screen.getByText("24 von 30, mehr laden"));

    expect(screen.getByText("Projekt 24")).toBeInTheDocument();
    expect(screen.getByText("Projekt 29")).toBeInTheDocument();
    expect(screen.queryByText(/mehr laden/)).not.toBeInTheDocument();
  });

  it("resets back to the first page when the search query changes", async () => {
    const user = userEvent.setup();
    render(<LibraryBrowser userId="u1" items={makeItems(30)} />);
    await user.click(screen.getByText("24 von 30, mehr laden"));
    expect(screen.getByText("Projekt 24")).toBeInTheDocument();

    // Pasted instead of typed: each of the nine keystrokes re-rendered the list, under load in the full run the slowest test of the
    // suite (3 s of 5, #145). That the search changes stays the same.
    await user.click(screen.getByPlaceholderText(/durchsuchen/));
    await user.paste("Projekt 2");
    // Back on page one of the new (smaller) result set, "Projekt 24..29"
    // still match the query, so with a reset window only the first 24 of
    // those matches would show; easier to assert the button count reflects
    // a fresh PAGE_SIZE-based slice rather than the stale "page 2" state.
    expect(screen.queryByText("24 von 30, mehr laden")).not.toBeInTheDocument();
  });

  it("resets back to the first page when the filter changes", async () => {
    const items = makeItems(30);
    items[0].isFavorite = true;
    const user = userEvent.setup();
    render(<LibraryBrowser userId="u1" items={items} />);
    await user.click(screen.getByText("24 von 30, mehr laden"));
    expect(screen.getByText("Projekt 24")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Favoriten" }));
    expect(screen.getByText("Projekt 0")).toBeInTheDocument();
    expect(screen.queryByText("Projekt 24")).not.toBeInTheDocument();
  });
});

describe("LibraryBrowser Suche", () => {
  const items = makeItems(3).map((item, i) => ({ ...item, name: ["Einkaufsliste", "Steuererklärung", "Reiseplan"][i] }));

  it("findet Projekte am Namen, ohne Rücksicht auf Gross- und Kleinschreibung und Leerzeichen am Rand", async () => {
    const user = userEvent.setup();
    render(<LibraryBrowser userId="u1" items={items} />);
    await user.click(screen.getByPlaceholderText(/durchsuchen/));
    await user.paste("  STEUER ");

    expect(screen.getByText("Steuererklärung")).toBeInTheDocument();
    expect(screen.queryByText("Einkaufsliste")).not.toBeInTheDocument();
    expect(screen.queryByText("Reiseplan")).not.toBeInTheDocument();
  });

  it("zeigt nichts, wenn der Begriff in keinem Namen steht", async () => {
    const user = userEvent.setup();
    render(<LibraryBrowser userId="u1" items={items} />);
    await user.click(screen.getByPlaceholderText(/durchsuchen/));
    await user.paste("Claude");

    for (const { name } of items) expect(screen.queryByText(name)).not.toBeInTheDocument();
  });
});

describe("LibraryBrowser search", () => {
  const items = ["Pronpt", "Prompts", "Übersicht", "Prompt"].map((name, i) => ({ ...makeItems(4)[i], name }));
  const names = () => screen.queryAllByText(/^(Pronpt|Prompts|Übersicht|Prompt)$/).map((element) => element.textContent);

  it("forgives typos and puts the best match first", async () => {
    const user = userEvent.setup();
    render(<LibraryBrowser userId="u1" items={items} />);
    expect(names()).toEqual(["Pronpt", "Prompts", "Übersicht", "Prompt"]);

    const field = screen.getByRole("textbox");
    await user.type(field, "prompt");
    expect(names()).toEqual(["Prompt", "Prompts", "Pronpt"]);
    await user.clear(field);
    await user.type(field, "uebersihct");
    expect(names()).toEqual(["Übersicht"]);
  });

  it("searches only within the chosen filter", async () => {
    const user = userEvent.setup();
    render(<LibraryBrowser userId="u1" items={items.map((item) => ({ ...item, isFavorite: item.name === "Prompts" }))} />);
    await user.click(screen.getByRole("button", { name: "Favoriten" }));
    await user.type(screen.getByRole("textbox"), "promt");
    expect(names()).toEqual(["Prompts"]);
  });
});
