import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import UpdatePasswordPage from "./page";

// getUser() confirms only "some valid session", not that it comes from a recovery link. Whoever had a session for another reason
// could thereby change the password without knowing the old one and without mailbox access.
const getUser = vi.fn();
const getClaims = vi.fn();

vi.mock("@/server/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser, getClaims } }),
}));

vi.mock("@/features/auth/components/update-password-experience", () => ({
  UpdatePasswordExperience: ({ email }: { email: string }) => (
    <div data-testid="update-password-experience">{email}</div>
  ),
}));

describe("UpdatePasswordPage", () => {
  it("zeigt das Formular, wenn die Sitzung aus einem Recovery-Link stammt", async () => {
    getUser.mockResolvedValue({ data: { user: { email: "kasum@example.test" } } });
    getClaims.mockResolvedValue({
      data: { claims: { amr: [{ method: "recovery", timestamp: 1 }] } },
      error: null,
    });

    render(await UpdatePasswordPage());

    expect(screen.getByTestId("update-password-experience")).toHaveTextContent(
      "kasum@example.test"
    );
  });

  it("zeigt den Fehler, wenn es gar keine Sitzung gibt", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    getClaims.mockResolvedValue({ data: null, error: { message: "no session" } });

    render(await UpdatePasswordPage());

    expect(screen.getByText("Invalid or expired link")).toBeInTheDocument();
    expect(screen.queryByTestId("update-password-experience")).not.toBeInTheDocument();
  });

  // The actual finding: a session exists but didn't come from a recovery link (e.g. an ordinary signed-in visitor who calls this URL directly).
  it("zeigt den Fehler, wenn eine Sitzung existiert, aber ohne Recovery-AMR", async () => {
    getUser.mockResolvedValue({ data: { user: { email: "kasum@example.test" } } });
    getClaims.mockResolvedValue({
      data: { claims: { amr: [{ method: "password", timestamp: 1 }] } },
      error: null,
    });

    render(await UpdatePasswordPage());

    expect(screen.getByText("Invalid or expired link")).toBeInTheDocument();
    expect(screen.queryByTestId("update-password-experience")).not.toBeInTheDocument();
  });

  // The way of our mail template (token_hash + verifyOtp): GoTrue ALWAYS issues `otp` for it, never `recovery`
  // (e2e/password-reset.spec.ts shows it on the real stack). Without this case every reset would end in "Link invalid".
  it("zeigt das Formular nach dem token_hash-Link: frische otp-Anmeldung", async () => {
    getUser.mockResolvedValue({ data: { user: { email: "kasum@example.test" } } });
    getClaims.mockResolvedValue({
      data: { claims: { amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] } },
      error: null,
    });

    render(await UpdatePasswordPage());

    expect(screen.getByTestId("update-password-experience")).toBeInTheDocument();
  });

  it("zeigt den Fehler bei einer otp-Sitzung von vor Stunden (gestohlenes Cookie, M-7)", async () => {
    getUser.mockResolvedValue({ data: { user: { email: "kasum@example.test" } } });
    getClaims.mockResolvedValue({
      data: { claims: { amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) - 3 * 60 * 60 }] } },
      error: null,
    });

    render(await UpdatePasswordPage());

    expect(screen.getByText("Invalid or expired link")).toBeInTheDocument();
    expect(screen.queryByTestId("update-password-experience")).not.toBeInTheDocument();
  });

  it("akzeptiert auch das RFC-8176-Stringformat der AMR-Liste", async () => {
    getUser.mockResolvedValue({ data: { user: { email: "kasum@example.test" } } });
    getClaims.mockResolvedValue({
      data: { claims: { amr: ["recovery"] } },
      error: null,
    });

    render(await UpdatePasswordPage());

    expect(screen.getByTestId("update-password-experience")).toBeInTheDocument();
  });
});
