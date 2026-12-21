import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "./theme-provider";

// A <script> that React renders itself in the browser is reported as an error. In dev mode Next puts its error window over the page
// for that, and the browser tests then find no button below it. React reports it only once per module, so the case stands in a file
// of its own and renders first.
describe("ThemeProvider im Browser", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("rendert das Anti-Flash-Script als Daten und meldet dabei nichts", () => {
    // jsdom doesn't know matchMedia, next-themes asks the system theme with it.
    vi.stubGlobal("matchMedia", () => ({ matches: false, addListener() {}, removeListener() {} }));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    const { container } = render(
      <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
        <p>Inhalt</p>
      </ThemeProvider>
    );

    expect(errors.mock.calls.map(([message]) => String(message))).toEqual([]);
    expect(container.querySelector("script")).toHaveAttribute("type", "application/json");
  });
});
