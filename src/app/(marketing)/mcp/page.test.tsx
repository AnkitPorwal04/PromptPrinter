import { render, screen, within } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import McpPage from "./page";
import { cliStartCommand, mcpSetup } from "@/features/marketing/lib/terminal-data";

describe("Seite /mcp", () => {
  // FadeIn waits with whileInView for an IntersectionObserver that jsdom doesn't know.
  beforeAll(() => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return [];
        }
      }
    );
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt die drei Schritte der Einrichtung mit Nummer und Befehl", () => {
    render(<McpPage />);
    const items = within(screen.getByRole("region", { name: "How to set it up" })).getAllByRole("listitem");
    expect(items.map((li) => li.querySelector("span")?.textContent)).toEqual(["1", "2", "3"]);
    expect(items.map((li) => li.querySelector("h3")?.textContent)).toEqual([
      "Sign in once",
      "In Claude Code",
      "In Claude Desktop",
    ]);
    const setup = mcpSetup();
    expect(items.map((li) => li.querySelector("pre code")?.textContent)).toEqual([
      cliStartCommand(),
      setup.claudeCode,
      setup.claudeDesktop,
    ]);
  });
});
