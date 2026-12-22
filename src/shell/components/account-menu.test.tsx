import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AccountMenu } from "./account-menu";
import { I18nProvider } from "@/shared/i18n/provider";
import { en } from "@/shared/i18n/messages/en";

const push = vi.fn();
const refresh = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/chats",
  useRouter: () => ({ push, refresh }),
}));

function renderMenu() {
  render(<AccountMenu collapsed={false} email="finn@example.com" isAdmin={false} />);
}

async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /Kontomenü$/ }));
}

describe("AccountMenu: Auslöser", () => {
  // #151: aria-haspopup would say "menu" and make arrow keys through the entries expected. The panel is a list of ordinary links and
  // buttons, so disclosure (aria-expanded) without a menu announcement.
  it("meldet nur auf/zu, kündigt kein Menü an", async () => {
    const user = userEvent.setup();
    renderMenu();
    const trigger = screen.getByRole("button", { name: /Kontomenü$/ });
    expect(trigger).not.toHaveAttribute("aria-haspopup");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    await user.click(trigger);
    expect(trigger).not.toHaveAttribute("aria-haspopup");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem")).not.toBeInTheDocument();
  });
});

describe("AccountMenu: Konto-Ziele", () => {
  it("führt zu Einstellungen, Nutzung und gespeicherten Prompts, nicht zu Abrechnung oder Tarifen", async () => {
    const user = userEvent.setup();
    renderMenu();
    await openMenu(user);
    const hrefs = Array.from(document.querySelectorAll("[data-account-menu] a")).map((a) => a.getAttribute("href"));
    expect(hrefs.slice(0, 3)).toEqual(["/settings", "/usage", "/prompts"]);
    expect(hrefs).not.toContain("/billing");
    expect(hrefs).not.toContain("/plans");
  });

  it("zeigt kein Abzeichen für ein gewöhnliches Konto, für ein Admin-Konto \"Admin\"", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<AccountMenu collapsed={false} email="finn@example.com" isAdmin={false} />);
    await openMenu(user);
    expect(screen.queryByText("Admin")).not.toBeInTheDocument();
    expect(screen.queryByText(/^free$/i)).not.toBeInTheDocument();
    unmount();

    render(<AccountMenu collapsed={false} email="finn@example.com" isAdmin />);
    // On the trigger and in the head of the open menu.
    expect(screen.getAllByText("Admin")).toHaveLength(1);
    await openMenu(user);
    expect(screen.getAllByText("Admin")).toHaveLength(2);
  });
});

describe("AccountMenu: Mehr erfahren", () => {
  beforeEach(() => push.mockClear());

  it("is closed until asked for", async () => {
    const user = userEvent.setup();
    renderMenu();
    await openMenu(user);
    const trigger = screen.getByRole("button", { name: "Mehr erfahren" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("group", { name: "Mehr erfahren" })).not.toBeInTheDocument();
  });

  it("lists help and every legal text, each in a new tab", async () => {
    const user = userEvent.setup();
    renderMenu();
    await openMenu(user);
    await user.click(screen.getByRole("button", { name: "Mehr erfahren" }));
    const group = screen.getByRole("group", { name: "Mehr erfahren" });
    const hrefs = Array.from(group.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual([
      "/docs",
      "/terms",
      "/acceptable-use",
      "/privacy",
      "/cookies",
      "/legal-notice",
    ]);
    for (const a of Array.from(group.querySelectorAll("a"))) {
      expect(a).toHaveAttribute("target", "_blank");
    }
  });

  it("opens from the keyboard and moves focus into the panel", async () => {
    const user = userEvent.setup();
    renderMenu();
    await openMenu(user);
    screen.getByRole("button", { name: "Mehr erfahren" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("link", { name: /Hilfe und Anleitungen/ })).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("link", { name: /Nutzungsbedingungen/ })).toHaveFocus();
  });

  it("closes the submenu on the first Escape and the whole menu on the second", async () => {
    const user = userEvent.setup();
    renderMenu();
    await openMenu(user);
    await user.click(screen.getByRole("button", { name: "Mehr erfahren" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Mehr erfahren" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mehr erfahren" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "Mehr erfahren" })).not.toBeInTheDocument();
  });
});

describe("AccountMenu in English", () => {
  it("renders labels, shortcut hints and the language list from the English dictionary", async () => {
    const user = userEvent.setup();
    render(
      <I18nProvider locale="en" messages={en}>
        <AccountMenu collapsed={false} email="finn@example.com" isAdmin={false} />
      </I18nProvider>
    );
    await user.click(screen.getByRole("button", { name: /Account menu$/ }));
    expect(screen.getByRole("link", { name: /Settings/ })).toHaveTextContent("Ctrl+,");

    const language = screen.getByRole("button", { name: /Language/ });
    expect(language).toHaveTextContent("English");
    await user.click(language);
    const group = screen.getByRole("group", { name: "Language" });
    expect(group).toHaveTextContent("Deutsch");
    expect(group).toHaveTextContent("English");
  });
});
