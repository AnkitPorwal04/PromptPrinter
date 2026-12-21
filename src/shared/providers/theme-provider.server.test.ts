import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ThemeProvider } from "./theme-provider";

// The anti-flash script runs only from the server's HTML. If it got a data type there, the browser wouldn't run it, and dark pages
// would flash light on load.
describe("ThemeProvider auf dem Server", () => {
  it("rendert das Script ohne Typ, mit dem Nonce, damit der Browser es ausführt", () => {
    const html = renderToString(
      createElement(
        ThemeProvider,
        { attribute: "class", defaultTheme: "dark", enableSystem: true, nonce: "abc123" },
        createElement("p", null, "Inhalt")
      )
    );

    // Everything between "<script" and the first ">": the start tag's attributes.
    const attributes = html.split("<script")[1]?.split(">")[0];
    expect(attributes).toContain('nonce="abc123"');
    expect(attributes).not.toContain("type=");
  });
});
