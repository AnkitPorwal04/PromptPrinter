import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SignInExperience } from "./sign-in-experience";
import { fillBeforeHydration, renderStaticPage, serverHtml } from "@tests/support/static-page";

const push = vi.fn();
const refresh = vi.fn();
const postAuthAction = vi.fn();
const visit = (url: string) => window.history.replaceState(null, "", url);

// Without `useSearchParams`: the page reads the address itself (lib/location-search.ts). If the component reads it after all, every
// test here fails because the stand-in doesn't offer it.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh }),
}));

// The form posts to /api/auth rather than calling Supabase from the browser,
// so that the Turnstile token is redeemed in the same request that signs in
// (app/api/auth/route.ts). These tests therefore assert what the form SENDS
// and how it renders what comes back; the credential handling itself, and the
// wording of a failure, belong to the route and are tested there.
vi.mock("@/shared/lib/auth-client", () => ({
  postAuthAction: (...args: unknown[]) => postAuthAction(...args),
}));

vi.mock("@/features/auth/components/auth-experience-shell", () => ({
  AuthExperienceShell: ({
    children,
    overlay,
  }: {
    children: React.ReactNode;
    overlay?: React.ReactNode;
  }) => (
    <div>
      {overlay}
      {children}
    </div>
  ),
}));

vi.mock("@/shared/brand/animated-mascot", () => ({
  AnimatedMascot: () => null,
}));

vi.mock("@/shared/brand/success-celebration", () => ({
  SuccessCelebration: ({ message, onDone }: { message: string; onDone: () => void }) => (
    <div role="status">
      {message}
      <button onClick={onDone}>weiter</button>
    </div>
  ),
}));

// Submits via fireEvent instead of clicking the submit button: the email
// input's native `type="email"` + `required` constraints would otherwise let
// jsdom's HTML5 validation swallow the "submit" event before our own Zod
// check ever runs, which is exactly the branch these tests exercise.
async function fillAndSubmit(email: string, password: string) {
  const user = userEvent.setup();
  const emailInput = screen.getByPlaceholderText("you@example.com");
  const passwordInput = screen.getByPlaceholderText("Password");
  if (email) await user.type(emailInput, email);
  if (password) await user.type(passwordInput, password);
  fireEvent.submit(emailInput.closest("form")!);
  return user;
}

describe("SignInExperience", () => {
  beforeEach(() => {
    visit("/login");
    push.mockReset();
    refresh.mockReset();
    postAuthAction.mockReset();
    postAuthAction.mockResolvedValue({ ok: true, session: true });
  });

  it("rejects an invalid email without calling the auth endpoint", async () => {
    render(<SignInExperience />);
    await fillAndSubmit("not-an-email", "password123");
    expect(screen.getByRole("alert")).toHaveTextContent("valid email");
    expect(postAuthAction).not.toHaveBeenCalled();
  });

  it("rejects an empty password without calling the auth endpoint", async () => {
    render(<SignInExperience />);
    await fillAndSubmit("user@example.com", "");
    expect(screen.getByRole("alert")).toHaveTextContent("Please enter your password");
    expect(postAuthAction).not.toHaveBeenCalled();
  });

  // Inverted by Security-Audit finding M-5: this used to assert that login
  // refused anything under 8 characters. A length rule on a LOGIN form only
  // locks out accounts whose (valid) password predates the current policy —
  // Supabase's own default minimum is 6. Short-but-real credentials must reach
  // the auth server, which is the only thing that can judge them.
  it("sends a short existing password through instead of blocking it", async () => {
    render(<SignInExperience />);
    await fillAndSubmit("user@example.com", "short");
    expect(postAuthAction).toHaveBeenCalledWith(
      expect.objectContaining({ email: "user@example.com", password: "short" }),
      null
    );
  });

  it("shows the failure the endpoint reported", async () => {
    postAuthAction.mockResolvedValue({
      ok: false,
      message: "Wrong email or password",
      captchaFailed: false,
    });
    render(<SignInExperience />);
    await fillAndSubmit("user@example.com", "password123");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong email or password");
  });

  it("surfaces a failed human check the same way, so the retry is obvious", async () => {
    postAuthAction.mockResolvedValue({
      ok: false,
      message: "The human check failed. Please reload the page and try again.",
      captchaFailed: true,
    });
    render(<SignInExperience />);
    await fillAndSubmit("user@example.com", "password123");
    expect(await screen.findByRole("alert")).toHaveTextContent("human check");
  });

  it("celebrates and redirects to the next param on success", async () => {
    visit("/login?next=/projects/42");
    render(<SignInExperience />);
    await fillAndSubmit("user@example.com", "password123");

    expect(postAuthAction).toHaveBeenCalledWith(
      { action: "sign-in", email: "user@example.com", password: "password123" },
      null
    );
    const celebration = await screen.findByRole("status");
    expect(celebration).toHaveTextContent("Signed in successfully");

    await userEvent.setup().click(screen.getByRole("button", { name: "weiter" }));
    expect(push).toHaveBeenCalledWith("/projects/42");
    expect(refresh).toHaveBeenCalled();
  });

  it("defaults the redirect target to /chats/new when no next param is given", async () => {
    render(<SignInExperience />);
    await fillAndSubmit("user@example.com", "password123");
    await userEvent.setup().click(await screen.findByRole("button", { name: "weiter" }));
    expect(push).toHaveBeenCalledWith("/chats/new");
  });

  it("prefills an error when arriving with error=auth_callback_failed", () => {
    visit("/login?error=auth_callback_failed");
    render(<SignInExperience />);
    expect(screen.getByRole("alert")).toHaveTextContent("confirmation or reset link");
  });

  // A cancelled or failed OAuth login used to show the same sentence about confirmation/reset links, which has nothing to do with it,
  // and a call to action ("request a new one") that doesn't exist for OAuth.
  it("prefills a distinct message for a self-cancelled OAuth login", () => {
    visit("/login?error=oauth_cancelled");
    render(<SignInExperience />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("cancelled");
    expect(alert).not.toHaveTextContent("confirmation or reset link");
  });

  it("prefills a distinct message for a genuine OAuth failure", () => {
    visit("/login?error=oauth_failed");
    render(<SignInExperience />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("didn't work");
    expect(alert).not.toHaveTextContent("confirmation or reset link");
  });

  it("never redirects to an attacker-supplied next target", async () => {
    visit("/login?" + new URLSearchParams({ next: "https://evil.example/phish" }));
    render(<SignInExperience />);
    await fillAndSubmit("user@example.com", "password123");
    await userEvent.setup().click(await screen.findByRole("button", { name: "weiter" }));
    expect(push).toHaveBeenCalledWith("/chats/new");
  });

  it("never redirects to a protocol-relative next target", async () => {
    visit("/login?" + new URLSearchParams({ next: "//evil.example" }));
    render(<SignInExperience />);
    await fillAndSubmit("user@example.com", "password123");
    await userEvent.setup().click(await screen.findByRole("button", { name: "weiter" }));
    expect(push).toHaveBeenCalledWith("/chats/new");
  });

  it("geht mit next aus der Adresse zum zweiten Faktor", async () => {
    postAuthAction.mockResolvedValue({ ok: true, mfaRequired: true });
    visit("/login?next=/projects/42");
    render(<SignInExperience />);
    await fillAndSubmit("user@example.com", "password123");
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/login/second-factor?next=%2Fprojects%2F42"));
  });

  // /login is statically prerendered: the HTML is built without a query and comes from the CDN. The page therefore reads `next` and
  // `error` only after hydration (lib/location-search.ts) and adopts what was in the fields until then (lib/prefilled-input.ts).
  describe("statisch vorgerendert", () => {
    it("liefert das Formular im Server-HTML, ohne die Adresse zu kennen", () => {
      const html = serverHtml(<SignInExperience />, "/login");
      expect(html).toContain("Welcome back");
      expect(html).toContain('id="login-email"');
      expect(html).toContain('id="login-password"');
      expect(html).not.toContain('role="alert"');
    });

    it("hydriert mit ?error= ohne Unterschied zum Server und zeigt die Meldung danach", async () => {
      const { hydrationErrors } = await renderStaticPage(<SignInExperience />, { url: "/login?error=oauth_cancelled" });
      expect(hydrationErrors).toEqual([]);
      expect(screen.getByRole("alert")).toHaveTextContent("cancelled");
    });

    it("übernimmt, was vor dem Hydrieren in den Feldern stand", async () => {
      await renderStaticPage(<SignInExperience />, {
        url: "/login?next=/projects/42",
        beforeHydration: (container) => {
          fillBeforeHydration(container, "#login-email", "user@example.com");
          fillBeforeHydration(container, "#login-password", "password123");
        },
      });
      fireEvent.submit(screen.getByPlaceholderText("you@example.com").closest("form")!);

      expect(postAuthAction).toHaveBeenCalledWith(
        { action: "sign-in", email: "user@example.com", password: "password123" },
        null
      );
      await screen.findByRole("status");
      // After rendering the values are still in the field: React does not reset it to an empty state.
      expect(screen.getByPlaceholderText("you@example.com")).toHaveValue("user@example.com");
      await userEvent.setup().click(screen.getByRole("button", { name: "weiter" }));
      expect(push).toHaveBeenCalledWith("/projects/42");
    });
  });
});
