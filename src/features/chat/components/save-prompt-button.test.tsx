import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SavePromptButton } from "./save-prompt-button";

const refresh = vi.fn();
const getUser = vi.fn();
const insert = vi.fn();
const update = vi.fn();
const updateFilters = vi.fn();
const written = vi.fn();
const toast = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

vi.mock("@/shared/ui/toast", () => ({
  useToast: () => ({ toast }),
}));

// insert(...).select() and update(...).eq().eq().select() both end in `written`, the database's result. Before a new version the
// button reads the row (select("outputs")…maybeSingle()): `stored`.
vi.mock("@/shared/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser },
    from: () => ({
      select: () => {
        const read = {
          eq: () => read,
          maybeSingle: async () => ({ data: stored && { outputs: stored }, error: null }),
        };
        return read;
      },
      insert: (row: unknown) => {
        insert(row);
        return { select: written };
      },
      update: (row: unknown) => {
        update(row);
        const chain = {
          eq: (column: string, value: unknown) => {
            updateFilters(column, value);
            return chain;
          },
          select: written,
        };
        return chain;
      },
    }),
  }),
}));

const target = { id: "prompt-7", title: "Brief an Anna", prompt: "Alte Fassung." };
// What is in the candidate's row when a new version is saved; null: deleted.
let stored: { prompt: string; title: string } | null;

// The state of the share comes from /api/prompts/<id>/share.
const fetchMock = vi.fn();
const shareAnswer = (token: string | null, ok = true) =>
  Promise.resolve({ ok, json: async () => ({ token }) } as Response);

describe("SavePromptButton", () => {
  beforeEach(() => {
    refresh.mockReset();
    getUser.mockReset().mockResolvedValue({ data: { user: { id: "user-1" } } });
    insert.mockReset();
    update.mockReset();
    updateFilters.mockReset();
    written.mockReset().mockResolvedValue({ data: [{ id: "neu" }], error: null });
    toast.mockReset();
    fetchMock.mockReset().mockImplementation(() => shareAnswer(null));
    vi.stubGlobal("fetch", fetchMock);
    stored = { prompt: target.prompt, title: target.title };
  });
  afterEach(() => vi.unstubAllGlobals());

  it("saves the prompt and switches to the saved state", async () => {
    render(<SavePromptButton projectId="p1" conversationId="c1" prompt="Du bist ein Tutor." />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Speichern" }));

    expect(await screen.findByRole("button", { name: "Gespeichert" })).toBeDisabled();
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        project_id: "p1",
        conversation_id: "c1",
        user_id: "user-1",
        outputs: expect.objectContaining({ prompt: "Du bist ein Tutor." }),
      })
    );
    expect(update).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });

  // QA finding F-7: saving used to re-arm after 2.5s, so the same prompt
  // could be saved arbitrarily often. It must now stay disabled for good.
  it("does not re-arm after saving (no duplicate saves)", async () => {
    render(<SavePromptButton projectId="p1" prompt="Du bist ein Tutor." />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Speichern" }));
    await screen.findByRole("button", { name: "Gespeichert" });

    expect(insert).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Gespeichert" })).toBeDisabled();
  });

  // The dedup check itself lives in chat-result-panel.tsx (extractSavedPromptContents
  // + savedPrompts prop); this pins the button's own contract with that check.
  it("starts disabled in the saved state when initiallySaved is true", () => {
    render(<SavePromptButton projectId="p1" prompt="Schon gespeichert." initiallySaved versionTarget={target} />);
    expect(screen.getByRole("button", { name: "Gespeichert" })).toBeDisabled();
    expect(insert).not.toHaveBeenCalled();
  });

  // QA finding N-1: saving is project-independent now — a global chat has
  // no projectId at all, not even an empty string, and must still save.
  it("saves with project_id and conversation_id null when both are omitted (a global chat)", async () => {
    render(<SavePromptButton prompt="Du bist ein Tutor." />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Speichern" }));

    expect(await screen.findByRole("button", { name: "Gespeichert" })).toBeDisabled();
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ project_id: null, conversation_id: null, user_id: "user-1" })
    );
  });

  it("shows an error toast and stays saveable when the insert fails", async () => {
    written.mockResolvedValue({ data: null, error: { message: "db down" } });
    render(<SavePromptButton projectId="p1" prompt="Du bist ein Tutor." />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Speichern" }));

    expect(await screen.findByRole("button", { name: "Speichern" })).not.toBeDisabled();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "error" }));
  });

  describe("mit einem Kandidaten für eine neue Version", () => {
    it("klappt zwei Wege auf und speichert als neue Version des Kandidaten, mit dessen Titel", async () => {
      render(<SavePromptButton projectId="p1" conversationId="c1" prompt="Neue Fassung." versionTarget={target} />);
      const user = userEvent.setup();
      const toggle = screen.getByRole("button", { name: "Speichern" });
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      await user.click(toggle);
      expect(toggle).toHaveAttribute("aria-expanded", "true");

      await user.click(screen.getByRole("button", { name: /Als neue Version/ }));

      expect(await screen.findByRole("button", { name: "Gespeichert" })).toBeDisabled();
      expect(update).toHaveBeenCalledWith({ outputs: { prompt: "Neue Fassung.", title: "Brief an Anna" } });
      expect(updateFilters).toHaveBeenCalledWith("id", "prompt-7");
      expect(updateFilters).toHaveBeenCalledWith("user_id", "user-1");
      expect(insert).not.toHaveBeenCalled();
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Neue Version von „Brief an Anna“ gespeichert", variant: "success" })
      );
    });

    it("legt auf Wunsch einen neuen Prompt an und vermerkt den Chat", async () => {
      render(<SavePromptButton conversationId="c1" prompt="Neue Fassung." versionTarget={target} />);
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Speichern" }));
      await user.click(screen.getByRole("button", { name: /Als neuen Prompt/ }));

      await screen.findByRole("button", { name: "Gespeichert" });
      expect(insert).toHaveBeenCalledWith(expect.objectContaining({ conversation_id: "c1", user_id: "user-1" }));
      expect(update).not.toHaveBeenCalled();
    });

    it("bietet keine Version an, wenn der Text dem Kandidaten gleicht", async () => {
      render(<SavePromptButton prompt="Alte Fassung." versionTarget={target} />);
      const button = screen.getByRole("button", { name: "Speichern" });
      expect(button).not.toHaveAttribute("aria-expanded");
      await userEvent.setup().click(button);
      await screen.findByRole("button", { name: "Gespeichert" });
      expect(insert).toHaveBeenCalledTimes(1);
    });

    it("schliesst die Wahl mit Escape, der Fokus geht zurück an den Knopf", async () => {
      render(<SavePromptButton prompt="Neue Fassung." versionTarget={target} />);
      const user = userEvent.setup();
      const toggle = screen.getByRole("button", { name: "Speichern" });
      await user.click(toggle);
      await user.keyboard("{Escape}");
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("button", { name: /Als neue Version/ })).toBeNull();
      expect(toggle).toHaveFocus();
    });

    it("meldet einen Fehler, wenn der Kandidat inzwischen gelöscht ist (keine Zeile geändert)", async () => {
      written.mockResolvedValue({ data: [], error: null });
      render(<SavePromptButton prompt="Neue Fassung." versionTarget={target} />);
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Speichern" }));
      await user.click(screen.getByRole("button", { name: /Als neue Version/ }));

      expect(await screen.findByRole("button", { name: "Speichern" })).not.toBeDisabled();
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "error" }));
    });

    it("meldet einen Fehler, wenn der Kandidat beim Lesen fehlt", async () => {
      stored = null;
      render(<SavePromptButton prompt="Neue Fassung." versionTarget={target} />);
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Speichern" }));
      await user.click(screen.getByRole("button", { name: /Als neue Version/ }));

      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Speichern fehlgeschlagen" }))
      );
      expect(update).not.toHaveBeenCalled();
    });

    // #382: another tab has changed the candidate in the meantime; the version from this chat does not replace it.
    it("schreibt keine neue Version, wenn der Kandidat inzwischen anderswo geändert wurde", async () => {
      stored = { prompt: "Anderswo geändert.", title: target.title };
      render(<SavePromptButton prompt="Neue Fassung." versionTarget={target} />);
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Speichern" }));
      await user.click(screen.getByRole("button", { name: /Als neue Version/ }));

      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Inzwischen anderswo geändert",
            description: "Nichts gespeichert. Lade die Seite neu, damit du den aktuellen Text siehst.",
            variant: "error",
          })
        )
      );
      expect(update).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Speichern" })).toBeEnabled();
    });

    it("behält bei der neuen Version den Titel, den der Prompt inzwischen hat", async () => {
      stored = { prompt: target.prompt, title: "Inzwischen umbenannt" };
      render(<SavePromptButton prompt="Neue Fassung." versionTarget={target} />);
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Speichern" }));
      await user.click(screen.getByRole("button", { name: /Als neue Version/ }));

      await screen.findByRole("button", { name: "Gespeichert" });
      expect(update).toHaveBeenCalledWith({ outputs: { prompt: "Neue Fassung.", title: "Inzwischen umbenannt" } });
    });
  });

  // A shared prompt is immediately under the link in its current version: a new version with a key or personal details asks first,
  // like editing and restoring on the card.
  describe("neue Version eines geteilten Prompts", () => {
    const TOKEN = "abcdefghijABCDEFGHIJ0123456789_-";
    const risky = "Nutze den Key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789";
    const title = "Vor dem Speichern kurz prüfen";

    async function chooseVersion() {
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Speichern" }));
      await user.click(screen.getByRole("button", { name: /Als neue Version/ }));
      return user;
    }

    it("fragt vor einem Schlüssel nach und schreibt erst nach dem Ja", async () => {
      fetchMock.mockImplementation(() => shareAnswer(TOKEN));
      render(<SavePromptButton prompt={risky} versionTarget={target} />);
      const user = await chooseVersion();

      const dialog = await screen.findByRole("dialog", { name: title });
      expect(dialog).toHaveTextContent("„Brief an Anna“ ist geteilt: die neue Version steht sofort unter dem Link.");
      expect(dialog).toHaveTextContent("Sieht nach einem Schlüssel oder Passwort aus");
      expect(fetchMock).toHaveBeenCalledWith("/api/prompts/prompt-7/share");
      expect(update).not.toHaveBeenCalled();

      await user.click(within(dialog).getByRole("button", { name: "Trotzdem speichern" }));
      expect(await screen.findByRole("button", { name: "Gespeichert" })).toBeDisabled();
      expect(update).toHaveBeenCalledWith({ outputs: { prompt: risky, title: "Brief an Anna" } });
      expect(updateFilters).toHaveBeenCalledWith("id", "prompt-7");
    });

    it("fragt auch nach, wenn sich der Stand nicht lesen lässt", async () => {
      fetchMock.mockImplementation(() => shareAnswer(null, false));
      render(<SavePromptButton prompt={risky} versionTarget={target} />);
      await chooseVersion();

      const dialog = await screen.findByRole("dialog", { name: title });
      expect(dialog).toHaveTextContent("Ob „Brief an Anna“ geteilt ist, konnte ich gerade nicht prüfen.");
      expect(update).not.toHaveBeenCalled();
    });

    it("schreibt nach Abbrechen nichts und lässt Speichern offen", async () => {
      fetchMock.mockImplementation(() => shareAnswer(TOKEN));
      render(<SavePromptButton prompt={risky} versionTarget={target} />);
      const user = await chooseVersion();

      await user.click(within(await screen.findByRole("dialog", { name: title })).getByRole("button", { name: "Abbrechen" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(update).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Speichern" })).toBeEnabled();
    });

    it("schreibt ohne Rückfrage, wenn der Prompt nicht geteilt ist", async () => {
      render(<SavePromptButton prompt={risky} versionTarget={target} />);
      await chooseVersion();

      expect(await screen.findByRole("button", { name: "Gespeichert" })).toBeDisabled();
      expect(update).toHaveBeenCalledWith({ outputs: { prompt: risky, title: "Brief an Anna" } });
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("liest den Stand nur, wenn der Text etwas enthält, das nicht öffentlich sein sollte", async () => {
      render(<SavePromptButton prompt="Neue Fassung." versionTarget={target} />);
      await chooseVersion();

      await screen.findByRole("button", { name: "Gespeichert" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("fragt bei einem neuen Prompt nicht nach: der ist noch nirgends geteilt", async () => {
      fetchMock.mockImplementation(() => shareAnswer(TOKEN));
      render(<SavePromptButton prompt={risky} versionTarget={target} />);
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Speichern" }));
      await user.click(screen.getByRole("button", { name: /Als neuen Prompt/ }));

      await screen.findByRole("button", { name: "Gespeichert" });
      expect(insert).toHaveBeenCalledTimes(1);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
