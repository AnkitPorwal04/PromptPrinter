import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SignUpExperience } from "./sign-up-experience";
import { fillBeforeHydration, renderStaticPage, serverHtml } from "@tests/support/static-page";
import { PASSWORD_COMMON_MESSAGE, PASSWORD_PERSONAL_MESSAGE, PASSWORD_RULE_HINT } from "@/shared/lib/password";

const push = vi.fn();
const refresh = vi.fn();
const postAuthAction = vi.fn();
const visit = (url: string) => window.history.replaceState(null, "", url);

// Without `useSearchParams`: the page reads the address itself (lib/location-search.ts). If the component reads it after all, every
// test here fails because the stand-in doesn't offer it.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh }),
}));

const getUser = vi.fn();
const profileUpdate = vi.fn();
const profileSelect = vi.fn();

// Sign-up and resend go through POST /api/auth so the Turnstile token is redeemed in the same request (app/api/auth/route.ts).
// Signing up itself writes nothing to the profile; the browser client is only imitated here so an attempt to write would show in
// the test.
vi.mock("@/shared/lib/auth-client", () => ({
  postAuthAction: (...args: unknown[]) => postAuthAction(...args),
}));

vi.mock("@/shared/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: () => profileSelect() }) }),
      update: (patch: unknown) => ({ eq: () => profileUpdate(patch) }),
    }),
  }),
}));

vi.mock("@/shared/lib/site-url", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/site-url")>()),
  siteUrl: (path: string) => `https://promptprinter.app${path}`,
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

// Same rationale as sign-in-experience.test.tsx: bypass jsdom's native
// type="email"/required constraint validation so our own Zod check runs.
// Ticks the terms checkbox by default, the one test exercising the
// terms guard passes acceptTerms: false explicitly.
async function fillAndSubmit(email: string, password: string, acceptTerms = true) {
  const user = userEvent.setup();
  const emailInput = screen.getByPlaceholderText("you@example.com");
  const passwordInput = screen.getByPlaceholderText(/^Password/);
  if (email) await user.type(emailInput, email);
  if (password) await user.type(passwordInput, password);
  if (acceptTerms) await user.click(screen.getByRole("checkbox"));
  fireEvent.submit(emailInput.closest("form")!);
  return user;
}

describe("SignUpExperience", () => {
  beforeEach(() => {
    visit("/signup");
    push.mockReset();
    refresh.mockReset();
    postAuthAction.mockReset();
    postAuthAction.mockResolvedValue({ ok: true, session: true });
  });

  it("rejects an invalid email without calling the auth endpoint", async () => {
    render(<SignUpExperience />);
    await fillAndSubmit("not-an-email", "Fensterbank-77x");
    expect(screen.getByRole("alert")).toHaveTextContent("valid email");
    expect(postAuthAction).not.toHaveBeenCalled();
  });

  it("rejects a password shorter than 8 characters", async () => {
    render(<SignUpExperience />);
    await fillAndSubmit("user@example.com", "short");
    expect(screen.getByRole("alert")).toHaveTextContent(PASSWORD_RULE_HINT);
    expect(postAuthAction).not.toHaveBeenCalled();
  });

  // Known passwords are rejected in the form already, before the captcha and before the network, so the single-use token isn't
  // burned. The route checks the same again.
  it.each(["Password123456", "P@ssw0rd2024!", "qwertyuiop"])(
    "weist das bekannte Passwort %s ab, ohne die Route zu rufen",
    async (password) => {
      render(<SignUpExperience />);
      await fillAndSubmit("user@example.com", password);
      expect(screen.getByRole("alert")).toHaveTextContent(PASSWORD_COMMON_MESSAGE);
      expect(postAuthAction).not.toHaveBeenCalled();
    }
  );

  it("weist ein Passwort mit der eigenen Adresse ab", async () => {
    render(<SignUpExperience />);
    await fillAndSubmit("kasumbajrami7@example.com", "xx-kasumbajrami-xx-9");
    expect(screen.getByRole("alert")).toHaveTextContent(PASSWORD_PERSONAL_MESSAGE);
    expect(postAuthAction).not.toHaveBeenCalled();
  });

  it("blocks submission until the terms checkbox is accepted", async () => {
    render(<SignUpExperience />);
    await fillAndSubmit("user@example.com", "Fensterbank-77x", false);
    expect(screen.getByRole("alert")).toHaveTextContent("terms of service");
    expect(postAuthAction).not.toHaveBeenCalled();
  });

  // The privacy policy is information, not a contract term: the checkbox must
  // not ask the user to "accept" it (Rechts-Audit 28.09.2026).
  it("asks to accept only the AGB and to take note of the privacy policy", () => {
    render(<SignUpExperience />);
    const checkbox = screen.getByRole("checkbox");
    const label = checkbox.closest("label");
    expect(label).toHaveTextContent("I accept the terms of service.");
    expect(label).toHaveTextContent("I have read the privacy policy.");
    expect(label).not.toHaveTextContent(/accept the privacy policy/i);
  });

  // The wording itself is the route's job (translateAuthError runs there);
  // what this asserts is that the form renders whatever came back.
  it("shows the failure the endpoint reported", async () => {
    postAuthAction.mockResolvedValue({
      ok: false,
      message: "This email is already registered, please sign in",
      captchaFailed: false,
    });
    render(<SignUpExperience />);
    await fillAndSubmit("user@example.com", "Fensterbank-77x");
    expect(await screen.findByRole("alert")).toHaveTextContent("already registered");
  });

  it("surfaces a failed human check instead of creating an account", async () => {
    postAuthAction.mockResolvedValue({
      ok: false,
      message: "The human check failed. Please reload the page and try again.",
      captchaFailed: true,
    });
    render(<SignUpExperience />);
    await fillAndSubmit("user@example.com", "Fensterbank-77x");
    expect(await screen.findByRole("alert")).toHaveTextContent("human check");
    expect(screen.queryByText("Email on its way")).not.toBeInTheDocument();
  });

  it("shows the confirmation-email state when signup returns no session", async () => {
    postAuthAction.mockResolvedValue({ ok: true, session: false });
    render(<SignUpExperience />);
    await fillAndSubmit("user@example.com", "Fensterbank-77x");

    expect(await screen.findByText("Email on its way")).toBeInTheDocument();
    // The confirmation link's absolute URL is built server-side now, so what
    // travels from here is the in-app path the route re-validates.
    expect(postAuthAction).toHaveBeenCalledWith(
      {
        action: "sign-up",
        email: "user@example.com",
        password: "Fensterbank-77x",
        next: "/chats/new",
      },
      null
    );
  });

  it("resends the confirmation email from the sent state", async () => {
    postAuthAction.mockResolvedValue({ ok: true, session: false });
    render(<SignUpExperience />);
    await fillAndSubmit("user@example.com", "Fensterbank-77x");
    await screen.findByText("Email on its way");

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Resend email/ }));

    expect(postAuthAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: "resend", email: "user@example.com" }),
      null
    );
    expect(await screen.findByText(/sent again/)).toBeInTheDocument();
  });

  it("celebrates and redirects immediately when a session comes back", async () => {
    render(<SignUpExperience />);
    await fillAndSubmit("user@example.com", "Fensterbank-77x");

    expect(await screen.findByRole("status")).toHaveTextContent("Account created");
    await userEvent.setup().click(screen.getByRole("button", { name: "weiter" }));
    expect(push).toHaveBeenCalledWith("/chats/new");
    expect(refresh).toHaveBeenCalled();
  });

  it("never redirects to an attacker-supplied next target", async () => {
    visit("/signup?" + new URLSearchParams({ next: "https://evil.example/phish" }));
    render(<SignUpExperience />);
    await fillAndSubmit("user@example.com", "Fensterbank-77x");
    await userEvent.setup().click(await screen.findByRole("button", { name: "weiter" }));
    expect(push).toHaveBeenCalledWith("/chats/new");
  });

  it("never redirects to a protocol-relative next target", async () => {
    visit("/signup?" + new URLSearchParams({ next: "//evil.example" }));
    render(<SignUpExperience />);
    await fillAndSubmit("user@example.com", "Fensterbank-77x");
    await userEvent.setup().click(await screen.findByRole("button", { name: "weiter" }));
    expect(push).toHaveBeenCalledWith("/chats/new");
  });
  // There is nothing to buy: an old link with ?plan=pro signals no interest and shows no Pro notice.
  describe("ein alter Link mit ?plan=pro", () => {
    beforeEach(() => {
      getUser.mockReset();
      profileSelect.mockReset();
      profileUpdate.mockReset();
      getUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
      profileSelect.mockResolvedValue({ data: { settings: { onboarding_done: true } } });
      profileUpdate.mockResolvedValue({ error: null });
      visit("/signup?plan=pro");
    });

    it("zeigt keinen Pro-Hinweis", () => {
      render(<SignUpExperience />);
      expect(screen.queryByText(/Du kommst über Pro/)).not.toBeInTheDocument();
      expect(screen.queryByText(/\bPro\b/)).not.toBeInTheDocument();
    });

    it("schreibt nach der Registrierung nichts ins Profil", async () => {
      render(<SignUpExperience />);
      await fillAndSubmit("neu@example.com", "sicheres-passwort");
      await screen.findByRole("status");
      expect(profileUpdate).not.toHaveBeenCalled();
      expect(getUser).not.toHaveBeenCalled();
    });
  });

  it("führt mit Sitzung zu next aus der Adresse", async () => {
    visit("/signup?next=/projects/42");
    render(<SignUpExperience />);
    await fillAndSubmit("user@example.com", "Fensterbank-77x");
    await userEvent.setup().click(await screen.findByRole("button", { name: "weiter" }));
    expect(push).toHaveBeenCalledWith("/projects/42");
  });

  it("schickt next aus der Adresse mit, damit der Bestätigungslink dorthin führt", async () => {
    postAuthAction.mockResolvedValue({ ok: true, session: false });
    visit("/signup?next=/projects/42");
    render(<SignUpExperience />);
    await fillAndSubmit("user@example.com", "Fensterbank-77x");
    await screen.findByText("Email on its way");
    expect(postAuthAction).toHaveBeenCalledWith(expect.objectContaining({ action: "sign-up", next: "/projects/42" }), null);

    await userEvent.setup().click(screen.getByRole("button", { name: /Resend email/ }));
    expect(postAuthAction).toHaveBeenLastCalledWith(expect.objectContaining({ action: "resend", next: "/projects/42" }), null);
  });

  // /signup is statically prerendered (lib/location-search.ts): the form is in the HTML, and what was entered before hydration is
  // adopted afterwards (lib/prefilled-input.ts).
  describe("statisch vorgerendert", () => {
    it("liefert das Formular im Server-HTML, ohne die Adresse zu kennen", () => {
      const html = serverHtml(<SignUpExperience />, "/signup");
      expect(html).toContain("Create your account");
      expect(html).toContain('id="signup-email"');
      expect(html).toContain('id="signup-password"');
      expect(html).toContain('type="checkbox"');
    });

    it("übernimmt Adresse, Passwort und Häkchen von vor dem Hydrieren", async () => {
      const { hydrationErrors } = await renderStaticPage(<SignUpExperience />, {
        url: "/signup?next=/projects/42",
        beforeHydration: (container) => {
          fillBeforeHydration(container, "#signup-email", "user@example.com");
          fillBeforeHydration(container, "#signup-password", "Fensterbank-77x");
          container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked = true;
        },
      });
      expect(hydrationErrors).toEqual([]);
      fireEvent.submit(screen.getByPlaceholderText("you@example.com").closest("form")!);

      expect(postAuthAction).toHaveBeenCalledWith(
        { action: "sign-up", email: "user@example.com", password: "Fensterbank-77x", next: "/projects/42" },
        null
      );
      await screen.findByRole("status");
      expect(screen.getByRole("checkbox")).toBeChecked();
    });
  });
});
