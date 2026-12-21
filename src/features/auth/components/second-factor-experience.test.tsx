import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const replace = vi.fn();
const refresh = vi.fn();
const router = { replace, refresh };
const visit = (url: string) => window.history.replaceState(null, "", url);
// Without `useSearchParams`: the page reads the address itself (lib/location-search.ts).
vi.mock("next/navigation", () => ({
  useRouter: () => router,
}));
vi.mock("@/features/auth/components/auth-experience-shell", () => ({
  AuthExperienceShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
const signOut = vi.fn();
vi.mock("@/shared/supabase/client", () => ({ createClient: () => ({ auth: { signOut } }) }));

import { SecondFactorExperience } from "./second-factor-experience";
import { fillBeforeHydration, renderStaticPage, serverHtml } from "@tests/support/static-page";

const fetchMock = vi.fn();

function reply(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

const needsCode = reply(200, { enabled: true, needsVerification: true, recoveryCodesLeft: null });

beforeEach(() => {
  vi.clearAllMocks();
  visit("/login/second-factor?next=/settings");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => (init ? reply(200, { ok: true }) : needsCode));
});
afterEach(() => vi.unstubAllGlobals());

const lastBody = () => JSON.parse(fetchMock.mock.calls.at(-1)![1].body as string);

describe("SecondFactorExperience", () => {
  it("nimmt nur Ziffern und lässt erst sechs davon los", async () => {
    render(<SecondFactorExperience />);
    const user = userEvent.setup();
    const input = screen.getByLabelText("Code from the app");
    await user.type(input, "12a3");
    expect(input).toHaveValue("123");
    expect(screen.getByRole("button", { name: "Confirm" })).toBeDisabled();
    await user.type(input, "456789");
    expect(input).toHaveValue("123456");
    expect(screen.getByRole("button", { name: "Confirm" })).toBeEnabled();
  });

  it("schickt den Code und geht danach an das Ziel", async () => {
    render(<SecondFactorExperience />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Code from the app"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings"));
    expect(lastBody()).toEqual({ action: "verify", code: "123456" });
    expect(refresh).toHaveBeenCalled();
  });

  it("zeigt die Meldung des Servers und bleibt stehen", async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init ? reply(400, { detail: "That code isn't right." }) : needsCode
    );
    render(<SecondFactorExperience />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Code from the app"), "000000");
    await user.click(screen.getByRole("button", { name: "Confirm" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("That code isn't right.");
    expect(replace).not.toHaveBeenCalled();
  });

  it("führt ohne Gerät zum Wiederherstellungscode und zum Kontakt", async () => {
    render(<SecondFactorExperience />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Lost your device/ }));

    expect(screen.getByRole("link", { name: "contact form" })).toHaveAttribute("href", "/contact");
    await user.type(screen.getByLabelText("Recovery code"), "BCDF-GHJK-LMNP-QRST");
    await user.click(screen.getByRole("button", { name: "Use code" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings"));
    expect(lastBody()).toEqual({ action: "recover", recoveryCode: "BCDF-GHJK-LMNP-QRST" });
  });

  it("geht sofort weiter, wenn die Sitzung den Schritt nicht braucht", async () => {
    fetchMock.mockResolvedValue(reply(200, { enabled: true, needsVerification: false, recoveryCodesLeft: 3 }));
    render(<SecondFactorExperience />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings"));
  });

  it("folgt keiner fremden Adresse", async () => {
    visit("/login/second-factor?next=" + encodeURIComponent("https://evil.example/"));
    fetchMock.mockResolvedValue(reply(200, { enabled: false, needsVerification: false, recoveryCodesLeft: null }));
    render(<SecondFactorExperience />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/chats/new"));
  });

  it("bleibt stehen, wenn der Status nicht zu lesen ist: die Eingabe schadet nicht", async () => {
    fetchMock.mockResolvedValue(reply(503, {}));
    render(<SecondFactorExperience />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Code from the app")).toBeInTheDocument();
  });

  // /login/second-factor is statically prerendered (lib/location-search.ts): the form is in the HTML, and a code typed before
  // hydration goes into state afterwards (lib/prefilled-input.ts).
  describe("statisch vorgerendert", () => {
    it("liefert das Formular im Server-HTML, ohne die Adresse zu kennen", () => {
      const html = serverHtml(<SecondFactorExperience />, "/login/second-factor");
      expect(html).toContain("One more step");
      expect(html).toContain('id="mfa-code"');
    });

    it("übernimmt einen vor dem Hydrieren eingetippten Code, nur seine Ziffern", async () => {
      const { hydrationErrors } = await renderStaticPage(<SecondFactorExperience />, {
        url: "/login/second-factor?next=/settings",
        beforeHydration: (container) => fillBeforeHydration(container, "#mfa-code", "123 456"),
      });
      expect(hydrationErrors).toEqual([]);
      expect(screen.getByLabelText("Code from the app")).toHaveValue("123456");

      await userEvent.setup().click(screen.getByRole("button", { name: "Confirm" }));
      await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings"));
      expect(lastBody()).toEqual({ action: "verify", code: "123456" });
    });
  });
});
