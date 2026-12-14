import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ThemeProvider } from "./theme-provider";

// Das Anti-Flash-Script läuft nur aus dem HTML des Servers. Bekäme es dort einen Datentyp, führte der Browser es
// nicht aus, und dunkle Seiten blitzten beim Laden hell auf.
describe("ThemeProvider auf dem Server", () => {
  it("rendert das Script ohne Typ, mit dem Nonce, damit der Browser es ausführt", () => {
    const html = renderToString(
      createElement(
        ThemeProvider,
        { attribute: "class", defaultTheme: "dark", enableSystem: true, nonce: "abc123" },
        createElement("p", null, "Inhalt")
      )
    );

    // Alles zwischen "<script" und dem ersten ">": die Attribute des Start-Tags.
    const attributes = html.split("<script")[1]?.split(">")[0];
    expect(attributes).toContain('nonce="abc123"');
    expect(attributes).not.toContain("type=");
  });
});
