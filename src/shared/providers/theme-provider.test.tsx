import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "./theme-provider";

// Ein <script>, das React im Browser selbst rendert, meldet es als Fehler. Next legt dafür im Dev-Modus sein
// Fehlerfenster über die Seite, und die Browser-Tests finden darunter keinen Knopf mehr. React meldet es nur einmal
// je Modul, deshalb steht der Fall in einer eigenen Datei und rendert zuerst.
describe("ThemeProvider im Browser", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("rendert das Anti-Flash-Script als Daten und meldet dabei nichts", () => {
    // jsdom kennt matchMedia nicht, next-themes fragt damit nach dem System-Theme.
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
