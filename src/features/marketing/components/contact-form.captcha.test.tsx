import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { CAPTCHA_MISSING_MESSAGE } from "@/shared/ui/use-turnstile";
import { ContactForm } from "./contact-form";

// With the site key set and the real widget: only Cloudflare's `window.turnstile` is imitated. A token can be redeemed once; after
// every call after which the form reappears it needs a new one.
vi.hoisted(() => {
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key");
});

const fetchMock = vi.fn();
const reset = vi.fn();
let rendered = 0;
let callback: (token: string) => void = () => {};

beforeEach(() => {
  fetchMock.mockReset();
  reset.mockReset();
  rendered = 0;
  vi.stubGlobal("fetch", fetchMock);
  window.turnstile = {
    render: (_container, params) => {
      callback = params.callback as (token: string) => void;
      return `widget-${++rendered}`;
    },
    reset,
    remove: vi.fn(),
  };
});

const deliver = (token: string) => act(() => callback(token));
const submit = () =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /Send message/ }));
  });
const fill = () => {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "mira@example.com" } });
  fireEvent.change(screen.getByLabelText("Your message"), { target: { value: "A message that is long enough." } });
};
const sentTokens = () => fetchMock.mock.calls.map((call) => JSON.parse(call[1].body as string).turnstileToken);

describe("Kontaktformular: Turnstile-Token", () => {
  it.each([
    ["ohne Verbindung", () => Promise.reject(new TypeError("Failed to fetch"))],
    [
      "bei einer Absage",
      () => Promise.resolve(new Response("{}", { status: 503, headers: { "content-type": "application/problem+json" } })),
    ],
    [
      "bei 200 mit einer HTML-Seite",
      () => Promise.resolve(new Response("<!doctype html>", { status: 200, headers: { "content-type": "text/html" } })),
    ],
  ])("wird %s verworfen, bis das Widget ein neues liefert", async (_label, answer) => {
    fetchMock.mockImplementation(answer);
    render(<ContactForm />);
    fill();
    deliver("token-1");
    await submit();
    expect(sentTokens()).toEqual(["token-1"]);
    expect(reset).toHaveBeenCalledWith("widget-1");

    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(CAPTCHA_MISSING_MESSAGE);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    deliver("token-2");
    await submit();
    expect(sentTokens()).toEqual(["token-1", "token-2"]);
  });

  it("gilt nach dem Senden nicht für die nächste Nachricht", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } })
    );
    render(<ContactForm />);
    fill();
    deliver("token-1");
    await submit();
    fireEvent.click(screen.getByRole("button", { name: "Write another message" }));
    expect(rendered).toBe(2);

    fill();
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(CAPTCHA_MISSING_MESSAGE);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
