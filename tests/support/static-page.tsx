import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { act, render } from "@testing-library/react";

// Reproduces what a statically prerendered page experiences in the browser: Next renders the HTML once at build, without a query
// (`/login`), the browser calls it with a query (`/login?next=…`), and until React hydrates, something can already stand in the
// fields (typed, filled in by the browser or a password manager). Applies to the sign-in pages (features/auth/lib/location-search.ts, features/auth/lib/prefilled-input.ts).

type StaticPageOptions = {
  /** The address in the browser, with query. The HTML arises under the same path without query. */
  url: string;
  /** Runs on the server HTML before React hydrates (fill fields, set ticks). */
  beforeHydration?: (container: HTMLElement) => void;
};

/** The HTML the server delivers for `ui`, rendered without a query. */
export function serverHtml(ui: ReactElement, path = "/"): string {
  window.history.replaceState(null, "", path);
  return renderToString(ui);
}

/**
 * Server HTML into the DOM, set the address with query, run `beforeHydration`, then hydrate. `hydrationErrors` collects what React
 * couldn't reconcile on hydrating (a difference between server and browser).
 */
export async function renderStaticPage(ui: ReactElement, { url, beforeHydration }: StaticPageOptions) {
  const path = new URL(url, "http://localhost").pathname;
  const container = document.createElement("div");
  container.innerHTML = serverHtml(ui, path);
  document.body.appendChild(container);
  window.history.replaceState(null, "", url);
  beforeHydration?.(container);

  const hydrationErrors: unknown[] = [];
  let result!: ReturnType<typeof render>;
  await act(async () => {
    result = render(ui, {
      container,
      hydrate: true,
      onRecoverableError: (error) => hydrationErrors.push(error),
    });
  });
  return { ...result, hydrationErrors };
}

/** Puts a value into a field of the server HTML, as typing or filling in does before hydration. */
export function fillBeforeHydration(container: HTMLElement, selector: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(selector);
  if (!input) throw new Error(`Kein Feld ${selector} im Server-HTML`);
  input.value = value;
}
