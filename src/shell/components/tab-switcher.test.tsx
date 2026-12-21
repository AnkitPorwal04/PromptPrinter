import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TabSwitcher as ReExported } from "./sidebar";
import { TabSwitcher } from "./tab-switcher";

// The sidebar's switcher lives in tab-switcher.tsx, the mobile menu imports it from sidebar.tsx. The pills' look comes from
// shared/ui/pill-switch.tsx. The behaviour is checked by sidebar.behavior.test.tsx through exactly this surface.

describe("tab-switcher.tsx", () => {
  it("sidebar.tsx führt denselben Umschalter weiter (kein zweiter Satz, kein abweichendes Verhalten)", () => {
    expect(ReExported).toBe(TabSwitcher);
  });

  it("rendert direkt aus der eigenen Datei: zwei Links, Chat zuerst, die aktive Pille trägt aria-current", () => {
    render(<TabSwitcher tab="projects" />);
    const [chat, project] = screen.getAllByRole("link");
    expect(chat).toHaveAttribute("href", "/chats");
    expect(project).toHaveAttribute("href", "/projects");
    expect(project).toHaveAttribute("aria-current", "page");
    expect(chat).not.toHaveAttribute("aria-current");
  });
});
