import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RequestPasswordResetExperience } from "./request-password-reset-experience";
import { fillBeforeHydration, renderStaticPage, serverHtml } from "@tests/support/static-page";

const postAuthAction = vi.fn();

// The form posts to /api/auth (Turnstile is redeemed there); what is checked is what it SENDS and how it shows the answer.
vi.mock("@/shared/lib/auth-client", () => ({
  postAuthAction: (...args: unknown[]) => postAuthAction(...args),
}));

vi.mock("@/features/auth/components/auth-experience-shell", () => ({
  AuthExperienceShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const form = () => screen.getByPlaceholderText("you@example.com").closest("form")!;

describe("RequestPasswordResetExperience", () => {
  beforeEach(() => {
    postAuthAction.mockReset();
    postAuthAction.mockResolvedValue({ ok: true });
  });

  it("weist eine ungültige Adresse ab, ohne die Route zu rufen", async () => {
    render(<RequestPasswordResetExperience />);
    await userEvent.setup().type(screen.getByPlaceholderText("you@example.com"), "keine-adresse");
    fireEvent.submit(form());
    expect(screen.getByRole("alert")).toHaveTextContent("valid email");
    expect(postAuthAction).not.toHaveBeenCalled();
  });

  it("schickt die Adresse und zeigt danach den Hinweis auf die Mail", async () => {
    render(<RequestPasswordResetExperience />);
    await userEvent.setup().type(screen.getByPlaceholderText("you@example.com"), "user@example.com");
    fireEvent.submit(form());
    expect(postAuthAction).toHaveBeenCalledWith({ action: "reset-password", email: "user@example.com" }, null);
    expect(await screen.findByText("Email on its way")).toBeInTheDocument();
  });

  // /reset-password is statically prerendered: the form is in the HTML, and what was entered before hydration is adopted afterwards
  // (lib/prefilled-input.ts).
  describe("statisch vorgerendert", () => {
    it("liefert das Formular im Server-HTML", () => {
      const html = serverHtml(<RequestPasswordResetExperience />, "/reset-password");
      expect(html).toContain("Forgot your password?");
      expect(html).toContain('id="reset-email"');
    });

    it("übernimmt eine vor dem Hydrieren eingetragene Adresse", async () => {
      const { hydrationErrors } = await renderStaticPage(<RequestPasswordResetExperience />, {
        url: "/reset-password",
        beforeHydration: (container) => fillBeforeHydration(container, "#reset-email", "user@example.com"),
      });
      expect(hydrationErrors).toEqual([]);
      fireEvent.submit(form());

      expect(postAuthAction).toHaveBeenCalledWith({ action: "reset-password", email: "user@example.com" }, null);
      expect(await screen.findByText("user@example.com")).toBeInTheDocument();
    });
  });
});
