import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

// TURNSTILE_SITE_KEY is read from process.env at module load time, so every
// test that needs a specific value must reset the module registry and
// re-import fresh — vi.stubEnv alone would arrive too late.
async function importWidget(siteKey: string | undefined) {
  vi.resetModules();
  if (siteKey === undefined) vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
  else vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", siteKey);
  return import("./turnstile-widget");
}

function scriptTag(): HTMLScriptElement | null {
  return document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
}

describe("TurnstileWidget", () => {
  beforeEach(() => {
    delete window.turnstile;
    document.querySelectorAll(`script[src="${SCRIPT_SRC}"]`).forEach((el) => el.remove());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    delete window.turnstile;
    document.querySelectorAll(`script[src="${SCRIPT_SRC}"]`).forEach((el) => el.remove());
  });

  it("renders nothing without a configured site key", async () => {
    const { TurnstileWidget } = await importWidget(undefined);
    const { container } = render(<TurnstileWidget onToken={() => {}} />);
    expect(container).toBeEmptyDOMElement();
    expect(scriptTag()).not.toBeInTheDocument();
  });

  it("renders the widget once the script loads and Turnstile calls render()", async () => {
    const { TurnstileWidget } = await importWidget("site-key-1");
    render(<TurnstileWidget onToken={() => {}} />);

    const script = scriptTag();
    expect(script).toBeInTheDocument();

    // Turnstile's own script sets window.turnstile as a side effect of
    // loading, before firing "load" — mirrored here in the same order.
    const renderSpy = vi.fn().mockReturnValue("widget-1");
    window.turnstile = { render: renderSpy, reset: vi.fn(), remove: vi.fn() };
    script!.dispatchEvent(new Event("load"));

    await waitFor(() => expect(renderSpy).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  // The most frequent case: an ad or script blocker prevents the script itself from loading, which fires "error", never "load".
  it("shows an error message when the script fails to load (blocked)", async () => {
    const { TurnstileWidget } = await importWidget("site-key-1");
    render(<TurnstileWidget onToken={() => {}} />);

    const script = scriptTag();
    script!.dispatchEvent(new Event("error"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "human check couldn"
    );
  });

  // The fallback for every other silent failure: the script loads, but render() never appears (e.g. a hanging Cloudflare check).
  it("shows an error message after the load timeout when nothing ever renders", async () => {
    vi.useFakeTimers();
    const { TurnstileWidget } = await importWidget("site-key-1");
    render(<TurnstileWidget onToken={() => {}} />);

    act(() => void vi.advanceTimersByTime(8000));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "human check couldn"
    );
  });

  // A LATE "load" (after the timeout, e.g. a slow company network) must not populate with render() the node that React has already
  // replaced with the error message: the user would then see a permanent error message while the real widget was rendered
  // invisibly somewhere.
  it("ignores a load event that fires after the timeout already gave up", async () => {
    vi.useFakeTimers();
    const { TurnstileWidget } = await importWidget("site-key-1");
    render(<TurnstileWidget onToken={() => {}} />);
    const script = scriptTag();

    act(() => void vi.advanceTimersByTime(8000));
    expect(screen.getByRole("alert")).toBeInTheDocument();

    const renderSpy = vi.fn().mockReturnValue("widget-1");
    window.turnstile = { render: renderSpy, reset: vi.fn(), remove: vi.fn() };
    act(() => void script!.dispatchEvent(new Event("load")));

    expect(renderSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("does not show an error if the widget renders before the timeout", async () => {
    vi.useFakeTimers();
    const { TurnstileWidget } = await importWidget("site-key-1");
    render(<TurnstileWidget onToken={() => {}} />);
    const script = scriptTag();

    const renderSpy = vi.fn().mockReturnValue("widget-1");
    window.turnstile = { render: renderSpy, reset: vi.fn(), remove: vi.fn() };
    act(() => void script!.dispatchEvent(new Event("load")));
    expect(renderSpy).toHaveBeenCalled();

    act(() => void vi.advanceTimersByTime(8000));

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
