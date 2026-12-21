import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { SignInExperience } from "./sign-in-experience";
import { SignUpExperience } from "./sign-up-experience";
import { RequestPasswordResetExperience } from "./request-password-reset-experience";
import { CAPTCHA_MISSING_MESSAGE } from "@/shared/ui/use-turnstile";

// With the site key set and the real widget: only Cloudflare's `window.turnstile` is imitated. A token can be redeemed once, so
// every branch after which the form stays must discard it and request a new one.
vi.hoisted(() => {
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key");
});

const postAuthAction = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/shared/lib/auth-client", () => ({
  postAuthAction: (...args: unknown[]) => postAuthAction(...args),
}));
vi.mock("@/features/auth/components/auth-experience-shell", () => ({
  AuthExperienceShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/shared/brand/animated-mascot", () => ({ AnimatedMascot: () => null }));

const reset = vi.fn();
let rendered = 0;
let callback: (token: string) => void = () => {};

beforeEach(() => {
  window.history.replaceState(null, "", "/login");
  postAuthAction.mockReset();
  reset.mockReset();
  rendered = 0;
  window.turnstile = {
    render: (_container, params) => {
      callback = params.callback as (token: string) => void;
      return `widget-${++rendered}`;
    },
    reset,
    remove: vi.fn(),
  };
});

/** The widget shown last reports a token. */
const deliver = (token: string) => act(() => callback(token));
const type = (placeholder: string | RegExp, value: string) =>
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
const submitForm = () =>
  act(async () => {
    fireEvent.submit(screen.getByPlaceholderText("you@example.com").closest("form")!);
  });
const click = (name: RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
const tokens = () => postAuthAction.mock.calls.map((call) => call[1]);

const REFUSED = { ok: false, message: "That went wrong", captchaFailed: false };

/**
 * After a call that used up the token: the widget issues a new one, until then the form sends nothing, afterwards the new token
 * goes along.
 */
async function expectFreshTokenNeeded(widgetId: string, send: () => Promise<void>) {
  expect(reset).toHaveBeenCalledWith(widgetId);
  const calls = postAuthAction.mock.calls.length;

  await send();
  expect(screen.getByRole("alert")).toHaveTextContent(CAPTCHA_MISSING_MESSAGE);
  expect(postAuthAction).toHaveBeenCalledTimes(calls);

  deliver("token-neu");
  await send();
  expect(tokens().at(-1)).toBe("token-neu");
}

describe("Turnstile-Token nach einem Fehlschlag", () => {
  it("Anmelden: eine Absage verwirft es", async () => {
    postAuthAction.mockResolvedValue(REFUSED);
    render(<SignInExperience />);
    type("you@example.com", "user@example.com");
    type("Password", "password123");
    deliver("token-1");
    await submitForm();
    expect(tokens()).toEqual(["token-1"]);
    expect(screen.getByRole("alert")).toHaveTextContent("That went wrong");

    await expectFreshTokenNeeded("widget-1", submitForm);
  });

  it("Registrieren: eine Absage verwirft es", async () => {
    postAuthAction.mockResolvedValue(REFUSED);
    render(<SignUpExperience />);
    type("you@example.com", "user@example.com");
    type(/^Password/, "Fensterbank-77x");
    fireEvent.click(screen.getByRole("checkbox"));
    deliver("token-1");
    await submitForm();
    expect(tokens()).toEqual(["token-1"]);

    await expectFreshTokenNeeded("widget-1", submitForm);
  });

  async function reachSentState() {
    postAuthAction.mockResolvedValue({ ok: true, session: false });
    render(<SignUpExperience />);
    type("you@example.com", "user@example.com");
    type(/^Password/, "Fensterbank-77x");
    fireEvent.click(screen.getByRole("checkbox"));
    deliver("token-1");
    await submitForm();
    expect(screen.getByText("Email on its way")).toBeInTheDocument();
    // The form's widget is gone, the mail view's is new.
    expect(rendered).toBe(2);
  }

  it("Registrieren ohne Sitzung: das verbrauchte Token geht nicht in die Mail-Ansicht mit", async () => {
    await reachSentState();
    await click(/Resend email/);
    expect(screen.getByRole("alert")).toHaveTextContent(CAPTCHA_MISSING_MESSAGE);
    expect(postAuthAction).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["gelungen", { ok: true, session: true }],
    ["abgewiesen", REFUSED],
  ])("Erneut senden (%s): das Token wird verworfen", async (_label, answer) => {
    await reachSentState();
    postAuthAction.mockResolvedValue(answer);
    deliver("token-2");
    reset.mockClear();
    await click(/Resend email/);
    expect(tokens()).toEqual(["token-1", "token-2"]);

    await expectFreshTokenNeeded("widget-2", () => click(/Resend email/));
  });

  it("Passwort zurücksetzen: eine Absage verwirft es", async () => {
    postAuthAction.mockResolvedValue(REFUSED);
    render(<RequestPasswordResetExperience />);
    type("you@example.com", "user@example.com");
    deliver("token-1");
    await submitForm();
    expect(tokens()).toEqual(["token-1"]);

    await expectFreshTokenNeeded("widget-1", submitForm);
  });
});
