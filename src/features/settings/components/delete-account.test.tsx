import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DeleteAccount } from "./delete-account";
import { de } from "@/shared/i18n/messages/de";

// #132: for "Delete account" the server demands a fresh sign-in and answers an old session with 403 and `code: "reauth_required"`.
// The dialog then shows the reason instead of the input field and leads to signing in again. What matters here above all is that it
// does NOT end as an ordinary error in this case.

const toast = vi.fn();
const signOut = vi.fn();
const fetchMock = vi.fn();

vi.mock("@/shared/ui/toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/shared/supabase/client", () => ({ createClient: () => ({ auth: { signOut } }) }));

const EMAIL = "anna@example.test";
const originalLocation = window.location;

function response(status: number, body: unknown) {
  const type = status < 400 ? "application/json" : "application/problem+json";
  return { ok: status < 400, status, headers: new Headers({ "content-type": type }), json: async () => body } as Response;
}

async function openAndConfirm() {
  const user = userEvent.setup();
  render(<DeleteAccount email={EMAIL} />);
  await user.click(screen.getByRole("button", { name: de.common.delete }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByPlaceholderText(EMAIL), EMAIL);
  await user.click(within(dialog).getByRole("button", { name: de.settings.deleteAccount.title }));
  return { user, dialog };
}

beforeEach(() => {
  toast.mockReset();
  signOut.mockReset();
  signOut.mockResolvedValue({ error: null });
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(window, "location", { configurable: true, writable: true, value: { href: "/settings" } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(window, "location", { configurable: true, writable: true, value: originalLocation });
});

describe("DeleteAccount: alte Sitzung", () => {
  it("zeigt den Grund statt des Eingabefelds und bietet die erneute Anmeldung an, ohne Fehler-Toast", async () => {
    fetchMock.mockResolvedValue(
      response(403, { detail: "Bitte melde dich erneut an.", code: "reauth_required" })
    );
    const { dialog } = await openAndConfirm();

    expect(fetchMock).toHaveBeenCalledWith("/api/account", { method: "DELETE" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(de.settings.deleteAccount.reauthBody);
    expect(within(dialog).queryByPlaceholderText(EMAIL)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: de.settings.deleteAccount.title })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: de.settings.deleteAccount.reauthAction })).toBeEnabled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("Neu anmelden beendet nur diese Sitzung und führt zur Anmeldung, die in die Einstellungen zurückkehrt", async () => {
    fetchMock.mockResolvedValue(response(403, { detail: "x", code: "reauth_required" }));
    const { user, dialog } = await openAndConfirm();

    await user.click(await within(dialog).findByRole("button", { name: de.settings.deleteAccount.reauthAction }));

    await waitFor(() => expect(window.location.href).toBe("/login?next=%2Fsettings"));
    // "local": the other devices stay signed in.
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    // Nothing was deleted, there was exactly this one call.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("geht auch zur Anmeldung, wenn das Abmelden scheitert", async () => {
    signOut.mockRejectedValue(new Error("offline"));
    fetchMock.mockResolvedValue(response(403, { detail: "x", code: "reauth_required" }));
    const { user, dialog } = await openAndConfirm();

    await user.click(await within(dialog).findByRole("button", { name: de.settings.deleteAccount.reauthAction }));
    await waitFor(() => expect(window.location.href).toBe("/login?next=%2Fsettings"));
  });

  it("beim nächsten Öffnen ist wieder das Eingabefeld da", async () => {
    fetchMock.mockResolvedValue(response(403, { detail: "x", code: "reauth_required" }));
    const { user, dialog } = await openAndConfirm();
    await within(dialog).findByRole("alert");

    await user.click(within(dialog).getByRole("button", { name: de.common.cancel }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: de.common.delete }));
    expect(await screen.findByPlaceholderText(EMAIL)).toBeInTheDocument();
  });
});

describe("DeleteAccount: andere Antworten", () => {
  it("ein anderer 403 (ohne Code) bleibt ein gewöhnlicher Fehler mit Toast und offenem Eingabefeld", async () => {
    fetchMock.mockResolvedValue(response(403, { detail: "Verboten." }));
    const { dialog } = await openAndConfirm();

    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast.mock.calls[0][0]).toMatchObject({ variant: "error", description: "Verboten." });
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(dialog).getByPlaceholderText(EMAIL)).toBeInTheDocument();
  });

  const gatewayTimeout = () =>
    Promise.resolve(new Response("<!DOCTYPE html><h1>504</h1>", { status: 504, headers: { "content-type": "text/html" } }));

  it.each([
    ["ein 504 mit HTML-Seite", gatewayTimeout, de.settings.tryAgain],
    ["kein Netz", () => Promise.reject(new TypeError("Failed to fetch")), de.common.networkError],
  ])("bei %s zeigt der Toast einen Satz aus dem Wörterbuch, nicht die Meldung des Browsers", async (_name, answer, text) => {
    fetchMock.mockImplementation(answer);
    const { dialog } = await openAndConfirm();

    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledWith({ title: de.settings.deleteAccount.failed, description: text, variant: "error" });
    expect(within(dialog).getByPlaceholderText(EMAIL)).toBeInTheDocument();
  });

  it("bei Erfolg geht es auf die Startseite", async () => {
    fetchMock.mockResolvedValue(response(200, { ok: true }));
    await openAndConfirm();
    await waitFor(() => expect(window.location.href).toBe("/"));
    expect(signOut).not.toHaveBeenCalled();
  });
});

// #368: the dialog holds the keyboard focus, also without an input field.
describe("DeleteAccount: Tastatur", () => {
  const trigger = () => screen.getByRole("button", { name: de.common.delete });

  async function openDialog() {
    const user = userEvent.setup();
    render(<DeleteAccount email={EMAIL} />);
    await user.click(trigger());
    const dialog = await screen.findByRole("dialog");
    // The focus comes only a moment after opening.
    await waitFor(() => expect(within(dialog).getByPlaceholderText(EMAIL)).toHaveFocus());
    return { user, dialog };
  }

  it("Tab bleibt im Dialog, in beide Richtungen", async () => {
    const { user, dialog } = await openDialog();
    const field = within(dialog).getByPlaceholderText(EMAIL);
    const cancel = within(dialog).getByRole("button", { name: de.common.cancel });

    // The delete button is still locked, Cancel is the last reachable element.
    await user.tab();
    expect(cancel).toHaveFocus();
    await user.tab();
    expect(field).toHaveFocus();
    await user.tab({ shift: true });
    expect(cancel).toHaveFocus();
  });

  it("Escape schliesst auch ausserhalb des Feldes und gibt den Fokus an den Auslöser zurück", async () => {
    const { user, dialog } = await openDialog();
    await user.tab();
    expect(within(dialog).getByRole("button", { name: de.common.cancel })).toHaveFocus();

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger()).toHaveFocus();
  });

  it("legt den Fokus bei der erneuten Anmeldung auf Abbrechen, und Escape schliesst auch dort", async () => {
    fetchMock.mockResolvedValue(response(403, { detail: "x", code: "reauth_required" }));
    const { user, dialog } = await openAndConfirm();
    await within(dialog).findByRole("alert");

    await waitFor(() => expect(within(dialog).getByRole("button", { name: de.common.cancel })).toHaveFocus());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("bleibt offen, solange gelöscht wird", async () => {
    fetchMock.mockReturnValue(new Promise<Response>(() => {}));
    const { user, dialog } = await openAndConfirm();

    await user.keyboard("{Escape}");
    await user.click(dialog.parentElement as HTMLElement);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("lässt sich mit Escape schliessen, auch wenn das Abmelden hängt", async () => {
    signOut.mockReturnValue(new Promise(() => {}));
    fetchMock.mockResolvedValue(response(403, { detail: "x", code: "reauth_required" }));
    const { user, dialog } = await openAndConfirm();
    await user.click(await within(dialog).findByRole("button", { name: de.settings.deleteAccount.reauthAction }));
    // Both buttons are locked, the way out is the keyboard or a click beside.
    expect(within(dialog).getByRole("button", { name: de.common.cancel })).toBeDisabled();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
