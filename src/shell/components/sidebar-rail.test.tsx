import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Rail } from "./sidebar-rail";

// The bar with the icons lives in sidebar-rail.tsx, split off from sidebar.tsx (file size). Its behaviour together with the
// sidebar is checked by sidebar.behavior.test.tsx; here it says that it also holds on its own.

vi.mock("@/shell/components/account-menu", () => ({
  AccountMenu: (p: { collapsed: boolean; email: string }) => (
    <div data-testid="account-menu" data-collapsed={String(p.collapsed)} data-email={p.email} />
  ),
}));

const account = { email: "anna@example.test", isAdmin: false, displayName: "Anna" };

describe("Rail", () => {
  it("zeigt Neuer Chat, die beiden Ziele und das eingeklappte Konto", () => {
    render(<Rail pathname="/projects/p1" {...account} />);
    expect(screen.getByRole("link", { name: "Neuer Chat" })).toHaveAttribute("href", "/chats/new");
    expect(screen.getByRole("link", { name: "Chats" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "Projekte" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("account-menu")).toHaveAttribute("data-collapsed", "true");
    expect(screen.getByTestId("account-menu")).toHaveAttribute("data-email", "anna@example.test");
  });
});
