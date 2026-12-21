import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MobileNav } from "./mobile-nav";

let pathname = "/chats";
const push = vi.fn();
const refresh = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push, refresh }),
}));

vi.mock("@/features/projects/components/new-project", () => ({
  NewProjectButton: () => <div data-testid="new-project-button" />,
}));

const chats = [
  { id: "c1", title: "Erste Idee" },
  { id: "c2", title: "Zweite Idee" },
];
const projects = [{ id: "p1", name: "Alpha", isFavorite: true }];

// jsdom doesn't know matchMedia. This dummy evaluates `(min-width: Npx)` against a controllable window width and, like the
// browser, reports only when a query's result changes.
let width = 390;
const watchers = new Set<() => void>();

function fakeMatchMedia(query: string) {
  const min = Number(/\(min-width: (\d+)px\)/.exec(query)?.[1]);
  const matches = () => width >= min;
  const own = new Map<(e: MediaQueryListEvent) => void, () => void>();
  return {
    media: query,
    get matches() {
      return matches();
    },
    addEventListener: (_type: "change", listener: (e: MediaQueryListEvent) => void) => {
      let last = matches();
      const watch = () => {
        if (matches() === last) return;
        last = matches();
        listener({ matches: last, media: query } as MediaQueryListEvent);
      };
      own.set(listener, watch);
      watchers.add(watch);
    },
    removeEventListener: (_type: "change", listener: (e: MediaQueryListEvent) => void) => {
      const watch = own.get(listener);
      if (watch) watchers.delete(watch);
    },
  };
}

function resizeTo(next: number) {
  act(() => {
    width = next;
    watchers.forEach((watch) => watch());
  });
}

describe("MobileNav", () => {
  beforeEach(() => {
    pathname = "/chats";
    document.body.style.overflow = "";
    width = 390;
    watchers.clear();
    vi.stubGlobal("matchMedia", fakeMatchMedia);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("is closed by default", () => {
    render(<MobileNav chats={chats} projects={[]} />);
    expect(screen.queryByText("Erste Idee")).not.toBeInTheDocument();
  });

  it("opens the drawer, shows the chat list, and locks body scroll", async () => {
    const user = userEvent.setup();
    render(<MobileNav chats={chats} projects={[]} />);
    await user.click(screen.getByRole("button", { name: "Menü öffnen" }));

    expect(screen.getByText("Erste Idee")).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");
  });

  it("hängt den Drawer an document.body, nicht in die Kopfleiste mit backdrop-filter", async () => {
    // An ancestor with backdrop-filter becomes the reference frame for `fixed inset-0`: the drawer was only 56 px high that way.
    const user = userEvent.setup();
    const { container } = render(<MobileNav chats={chats} projects={[]} />);
    await user.click(screen.getByRole("button", { name: "Menü öffnen" }));

    const drawer = screen.getByText("Erste Idee").closest("aside");
    expect(drawer).not.toBeNull();
    expect(container.contains(drawer)).toBe(false);
    expect(drawer?.parentElement?.parentElement).toBe(document.body);
  });

  it("lists the account destinations and a collapsible 'Mehr erfahren'", async () => {
    const user = userEvent.setup();
    render(<MobileNav chats={chats} projects={[]} />);
    await user.click(screen.getByRole("button", { name: "Menü öffnen" }));

    expect(screen.getByRole("link", { name: "Nutzung" })).toHaveAttribute("href", "/usage");
    expect(screen.getByRole("link", { name: "Gespeicherte Prompts" })).toHaveAttribute("href", "/prompts");
    // Billing and plans don't exist: PromptPrinter costs nothing.
    const hrefs = Array.from(document.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(hrefs).not.toContain("/billing");
    expect(hrefs).not.toContain("/plans");
    const more = screen.getByRole("button", { name: "Mehr erfahren" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    await user.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: /Nutzungsrichtlinie/ })).toHaveAttribute(
      "href",
      "/acceptable-use"
    );
  });

  it("closes on Escape and restores body scroll", async () => {
    const user = userEvent.setup();
    render(<MobileNav chats={chats} projects={[]} />);
    await user.click(screen.getByRole("button", { name: "Menü öffnen" }));
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByText("Erste Idee")).not.toBeInTheDocument());
    expect(document.body.style.overflow).toBe("");
  });

  it("schliesst den Drawer ab 768 px und gibt das Scrollen wieder frei", async () => {
    const user = userEvent.setup();
    render(<MobileNav chats={chats} projects={[]} />);
    await user.click(screen.getByRole("button", { name: "Menü öffnen" }));

    resizeTo(767);
    expect(screen.getByRole("button", { name: "Menü öffnen" })).toHaveAttribute("aria-expanded", "true");
    expect(document.body.style.overflow).toBe("hidden");

    resizeTo(768);
    expect(screen.getByRole("button", { name: "Menü öffnen" })).toHaveAttribute("aria-expanded", "false");
    expect(document.body.style.overflow).toBe("");
    await waitFor(() => expect(screen.queryByText("Erste Idee")).not.toBeInTheDocument());
    // Closed also means: nobody observes the width any more.
    expect(watchers.size).toBe(0);
  });

  // #368: the drawer is a modal window.
  async function openDrawer() {
    const user = userEvent.setup();
    render(<MobileNav chats={chats} projects={[]} />);
    await user.click(screen.getByRole("button", { name: "Menü öffnen" }));
    const drawer = screen.getByRole("dialog", { name: "Menü" });
    const [backdrop, close] = screen.getAllByRole("button", { name: "Menü schliessen" });
    // Focus comes only a moment after opening.
    await waitFor(() => expect(close).toHaveFocus());
    return { user, drawer, backdrop, close };
  }

  it("ist ein benannter modaler Dialog und holt den Fokus auf den Schliessen-Knopf", async () => {
    const { drawer } = await openDrawer();
    expect(drawer).toHaveAttribute("aria-modal", "true");
    expect(drawer).toContainElement(screen.getByText("Erste Idee"));
  });

  it("hält Tab im Drawer, der Hintergrund ist mit der Tastatur nicht erreichbar", async () => {
    const { user, backdrop, close } = await openDrawer();
    const logo = screen.getByRole("dialog").querySelector("a") as HTMLElement;
    const signOut = screen.getByRole("button", { name: "Abmelden" });

    await user.tab({ shift: true });
    expect(logo).toHaveFocus();
    await user.tab({ shift: true });
    expect(signOut).toHaveFocus();
    await user.tab();
    expect(logo).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    expect(backdrop).toHaveAttribute("tabindex", "-1");
  });

  it("gibt den Fokus nach Escape an den Menü-Knopf zurück", async () => {
    const { user } = await openDrawer();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Menü öffnen" })).toHaveFocus();
  });

  it("closes when the backdrop is clicked", async () => {
    // Both the backdrop and the X button share the "Menü schliessen" label, the backdrop is the first one in DOM order.
    const user = userEvent.setup();
    render(<MobileNav chats={chats} projects={[]} />);
    await user.click(screen.getByRole("button", { name: "Menü öffnen" }));
    const [backdrop] = screen.getAllByRole("button", { name: "Menü schliessen" });
    await user.click(backdrop);

    // AnimatePresence keeps the drawer mounted through its exit transition.
    await waitFor(() => expect(screen.queryByText("Erste Idee")).not.toBeInTheDocument());
  });

  it("closes when a chat link is tapped", async () => {
    const user = userEvent.setup();
    render(<MobileNav chats={chats} projects={[]} />);
    await user.click(screen.getByRole("button", { name: "Menü öffnen" }));
    await user.click(screen.getByText("Erste Idee"));

    await waitFor(() => expect(screen.queryByText("Erste Idee")).not.toBeInTheDocument());
  });

  it("closes automatically when the route changes", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<MobileNav chats={chats} projects={[]} />);
    await user.click(screen.getByRole("button", { name: "Menü öffnen" }));
    expect(screen.getByText("Erste Idee")).toBeInTheDocument();

    pathname = "/chats/c1";
    rerender(<MobileNav chats={chats} projects={[]} />);

    await waitFor(() => expect(screen.queryByText("Erste Idee")).not.toBeInTheDocument());
  });

  it("marks the active chat and shows the empty hint when there are none", async () => {
    pathname = "/chats/c2";
    const user = userEvent.setup();
    render(<MobileNav chats={chats} projects={[]} />);
    await user.click(screen.getByRole("button", { name: "Menü öffnen" }));

    expect(screen.getByText("Zweite Idee").closest("a")).toHaveAttribute(
      "aria-current",
      "page"
    );
  });

  it("shows the projects list with favorites when on a /projects route", async () => {
    pathname = "/projects/p1";
    const user = userEvent.setup();
    render(<MobileNav chats={chats} projects={projects} />);
    await user.click(screen.getByRole("button", { name: "Menü öffnen" }));

    expect(screen.getByText("Alpha").closest("a")).toHaveAttribute("aria-current", "page");
    expect(screen.getByLabelText("Angepinnt")).toBeInTheDocument();
    expect(screen.queryByText("Erste Idee")).not.toBeInTheDocument();
  });

  it("shows the empty-projects hint", async () => {
    pathname = "/projects";
    const user = userEvent.setup();
    render(<MobileNav chats={chats} projects={[]} />);
    await user.click(screen.getByRole("button", { name: "Menü öffnen" }));

    expect(screen.getByText("Noch kein Projekt angelegt.")).toBeInTheDocument();
  });
});
