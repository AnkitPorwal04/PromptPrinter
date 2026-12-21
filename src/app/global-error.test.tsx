import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import GlobalError from "./global-error";

// #401: the text of the last error boundary appears exactly when something went wrong, and should then be a whole sentence. The
// page brings `<html>` and `<body>` itself, so it is rendered as markup instead of mounted in a <div>. The text is compared as
// the browser shows it: line breaks in the source count as one space.
function paragraphs(): string[] {
  const markup = renderToStaticMarkup(<GlobalError error={new Error("kaputt")} reset={vi.fn()} />);
  const doc = new DOMParser().parseFromString(markup, "text/html");
  return [...doc.querySelectorAll("p")].map((p) => (p.textContent ?? "").replace(/\s+/g, " ").trim());
}

describe("GlobalError", () => {
  it("sagt in zwei ganzen Sätzen, wie es weitergeht", () => {
    expect(paragraphs()).toEqual([
      "An unexpected error stopped the app. Try again. If the problem stays, reload the page a little later.",
    ]);
  });
});
