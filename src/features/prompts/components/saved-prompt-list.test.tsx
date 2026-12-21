import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { okWrite, failedWrite } from "@tests/support/supabase-query";
import { SavedPromptList } from "./saved-prompt-list";
import type { SavedPrompt } from "@/shared/lib/saved-prompts";

const refresh = vi.fn();
const toast = vi.fn();
const update = vi.fn();
const del = vi.fn();
const writeText = vi.fn().mockResolvedValue(undefined);

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

const downloadPdf = vi.fn();
vi.mock("@/features/prompts/lib/pdf-export", () => ({
  downloadMarkdownAsPdf: (...args: unknown[]) => downloadPdf(...args),
}));

vi.mock("@/shared/ui/toast", () => ({
  useToast: () => ({ toast }),
}));

// On unfolding the card reads the number of versions (saved_prompt_versions, `head`), in the open history a page (`.range()`) and
// the texts of the compared versions (`.in()`), plus the share state through /api/prompts/<id>/share (fetch); by this state
// renaming, editing and restoring check.
let versionRows: { version: number; content: string; created_at: string }[] = [];
function readChain(options?: { head?: boolean }) {
  let versions: number[] = [];
  const sorted = () => [...versionRows].sort((a, b) => b.version - a.version);
  const chain = {
    eq: () => chain,
    order: () => chain,
    in: (_column: string, list: number[]) => {
      versions = list;
      return chain;
    },
    range: async () => ({ data: sorted(), error: null, count: versionRows.length }),
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve(
        options?.head
          ? { data: null, error: null, count: versionRows.length }
          : { data: sorted().filter((r) => versions.includes(r.version)), error: null }
      ).then(resolve),
  };
  return chain;
}
// Before every write the card reads the row (select("outputs")…maybeSingle()): `stored`, null means deleted.
let stored: { prompt: string; title: string } | null;
function storedRow() {
  const chain = { eq: () => chain, maybeSingle: async () => ({ data: stored && { outputs: stored }, error: null }) };
  return chain;
}
vi.mock("@/shared/supabase/client", () => ({
  createClient: () => ({
    from: (table: string) =>
      table === "saved_prompt_versions"
        ? { select: (_columns: string, options?: { head?: boolean }) => readChain(options) }
        : { select: () => storedRow(), update, delete: del },
  }),
}));

const TOKEN = "abcdefghijABCDEFGHIJ0123456789_-";
const fetchMock = vi.fn();
const shareAnswer = (token: string | null, ok = true) =>
  Promise.resolve({ ok, json: async () => ({ token }) } as Response);

/** update().eq().eq().select("id"): the row is written, or the write fails. */
function writtenRow(error: { message: string } | null = null) {
  const chain = {
    eq: vi.fn((_column: string, _value: unknown) => chain),
    select: async () => ({ data: error ? null : [{ id: "p1" }], error }),
  };
  return chain;
}

const prompt: SavedPrompt = {
  id: "p1",
  title: "Alter Name",
  content: "Du bist ein hilfreicher Assistent.",
  createdAt: new Date().toISOString(),
};

// A title list: collapsed only the name, a click unfolds the prompt with its actions.
async function openPrompt(user: ReturnType<typeof userEvent.setup>, name = "Alter Name") {
  await user.click(screen.getByRole("button", { name }));
}

describe("SavedPromptList", () => {
  beforeEach(() => {
    refresh.mockReset();
    toast.mockReset();
    update.mockReset();
    del.mockReset();
    writeText.mockClear();
    update.mockReturnValue(writtenRow());
    del.mockReturnValue(okWrite());
    stored = { prompt: prompt.content, title: prompt.title };
    versionRows = [{ version: 1, content: prompt.content, created_at: prompt.createdAt }];
    // Default: not shared.
    fetchMock.mockReset().mockImplementation(() => shareAnswer(null));
    vi.stubGlobal("fetch", fetchMock);
    // Deliberately not defining navigator.clipboard here: user-event's
    // clipboard interception is wired up at setup() time, so it must run
    // before navigator.clipboard is ever (re)defined, or its click
    // simulation never reaches a test's writeText mock. The one test that
    // needs it (below) does both in the right order itself.
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("list of titles", () => {
    it("shows only the title while closed", () => {
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);
      expect(screen.getByRole("button", { name: "Alter Name" })).toHaveAttribute(
        "aria-expanded",
        "false"
      );
      expect(screen.queryByText("Du bist ein hilfreicher Assistent.")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Kopieren/ })).not.toBeInTheDocument();
    });

    it("opens the prompt on click and closes it again", async () => {
      const user = userEvent.setup();
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);

      await openPrompt(user);
      expect(screen.getByRole("button", { name: "Alter Name" })).toHaveAttribute(
        "aria-expanded",
        "true"
      );
      expect(screen.getByText("Du bist ein hilfreicher Assistent.")).toBeInTheDocument();

      await openPrompt(user);
      expect(screen.queryByText("Du bist ein hilfreicher Assistent.")).not.toBeInTheDocument();
    });

    it("opens each prompt on its own", async () => {
      const user = userEvent.setup();
      const second: SavedPrompt = { ...prompt, id: "p2", title: "Zweiter", content: "Zweiter Text." };
      render(<SavedPromptList userId="u1" prompts={[prompt, second]} />);

      await openPrompt(user, "Zweiter");
      expect(screen.getByText("Zweiter Text.")).toBeInTheDocument();
      expect(screen.queryByText("Du bist ein hilfreicher Assistent.")).not.toBeInTheDocument();
    });
  });

  it("shows the PDF export button for every account", async () => {
    const user = userEvent.setup();
    render(<SavedPromptList userId="u1" prompts={[prompt]} />);
    await openPrompt(user);
    expect(screen.getByRole("button", { name: "Als PDF exportieren" })).toBeInTheDocument();
  });

  describe("PDF export notice", () => {
    async function exportPdf() {
      const user = userEvent.setup();
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);
      await openPrompt(user);
      await user.click(screen.getByRole("button", { name: "Als PDF exportieren" }));
      await waitFor(() => expect(downloadPdf).toHaveBeenCalledWith("Alter Name.pdf", "Alter Name", prompt.content));
    }

    it("stays quiet when every character made it into the PDF", async () => {
      downloadPdf.mockReset().mockResolvedValue(undefined);
      await exportPdf();
      expect(toast).not.toHaveBeenCalled();
    });

    it("says which characters are missing", async () => {
      downloadPdf.mockReset().mockResolvedValue("missingCharacters");
      await exportPdf();
      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith({
          title: "In der PDF fehlen Zeichen",
          description: expect.stringContaining("Chinesisch"),
          variant: "error",
        })
      );
    });

    it("says when the font couldn't be loaded", async () => {
      downloadPdf.mockReset().mockResolvedValue("fontUnavailable");
      await exportPdf();
      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith({
          title: "In der PDF fehlen Zeichen",
          description: expect.stringContaining("Verbindung"),
          variant: "error",
        })
      );
    });
  });

  it("copies the prompt content", async () => {
    // user-event's clipboard interception is wired up at setup() time, so
    // it must run before navigator.clipboard is (re)defined below, or its
    // own click simulation never reaches this test's writeText mock.
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<SavedPromptList userId="u1" prompts={[prompt]} />);
    await openPrompt(user);
    await user.click(screen.getByRole("button", { name: /Kopieren/ }));
    expect(writeText).toHaveBeenCalledWith(prompt.content);
  });

  describe("filling in placeholders", () => {
    const template: SavedPrompt = {
      ...prompt,
      id: "p3",
      title: "Brief",
      content: "Schreib an [Name des Vermieters] wegen [Thema]. Unterschrift: [dein Name]",
    };

    it("offers the chat's form, with a hint that does not mention the test run", async () => {
      const user = userEvent.setup();
      render(<SavedPromptList userId="u1" prompts={[template]} />);
      await openPrompt(user, "Brief");

      await user.click(screen.getByRole("button", { name: "Platzhalter ausfüllen (3)" }));
      expect(screen.getByText(/Gespeichert bleibt der Prompt mit seinen Platzhaltern/)).toBeInTheDocument();
      expect(screen.queryByText(/Probelauf/)).not.toBeInTheDocument();

      await user.type(screen.getByLabelText("Name des Vermieters"), "Frau Muster");
      expect(screen.getByText("Schreib an Frau Muster wegen [Thema]. Unterschrift: [dein Name]")).toBeInTheDocument();
    });

    it("copies the filled-in version from the form and keeps the saved text in the bar", async () => {
      const user = userEvent.setup();
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
      render(<SavedPromptList userId="u1" prompts={[template]} />);
      await openPrompt(user, "Brief");
      await user.click(screen.getByRole("button", { name: "Platzhalter ausfüllen (3)" }));
      await user.type(screen.getByLabelText("Thema"), "Heizung");

      await user.click(screen.getByRole("button", { name: "Ausgefüllt kopieren" }));
      expect(writeText).toHaveBeenLastCalledWith("Schreib an [Name des Vermieters] wegen Heizung. Unterschrift: [dein Name]");
      await user.click(screen.getByRole("button", { name: "Kopieren" }));
      expect(writeText).toHaveBeenLastCalledWith(template.content);
    });

    it("hands what is filled in to the developer export", async () => {
      const user = userEvent.setup();
      render(<SavedPromptList userId="u1" prompts={[template]} />);
      await openPrompt(user, "Brief");
      await user.click(screen.getByRole("button", { name: "Platzhalter ausfüllen (3)" }));
      await user.type(screen.getByLabelText("Thema"), "Heizung");
      await user.click(screen.getByRole("button", { name: "„dein Name“ nicht als Platzhalter behandeln" }));

      await user.click(screen.getByRole("button", { name: "Für Entwickler exportieren" }));
      const body = JSON.parse(screen.getByLabelText("Vorschau des Exports").textContent!);
      expect(body.messages[0].content).toBe("Schreib an {{name_des_vermieters}} wegen Heizung. Unterschrift: [dein Name]");
    });

    it("shows no form for a prompt without placeholders", async () => {
      const user = userEvent.setup();
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);
      await openPrompt(user);
      expect(screen.queryByRole("button", { name: /Platzhalter ausfüllen/ })).not.toBeInTheDocument();
    });
  });

  // QA finding N-1: naming is the point of a saved-prompt library
  // ("sessionStartPrompt"), so a saved prompt must be renameable.
  describe("renaming", () => {
    it("renames the prompt, keeping the rest of the outputs JSONB, and refreshes", async () => {
      const chain = writtenRow();
      update.mockReturnValue(chain);
      const user = userEvent.setup();
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);

      await openPrompt(user);
      await user.click(screen.getByRole("button", { name: "„Alter Name“ umbenennen" }));
      const input = screen.getByLabelText("Neuer Name für den Prompt");
      await user.clear(input);
      await user.type(input, "sessionStartPrompt{Enter}");

      expect(update).toHaveBeenCalledWith({
        outputs: { prompt: prompt.content, title: "sessionStartPrompt" },
      });
      expect(chain.eq).toHaveBeenCalledWith("id", "p1");
      expect(refresh).toHaveBeenCalled();
      // The list re-renders with the new title from local state, without
      // waiting on the server refresh to reflect it.
      expect(await screen.findByRole("button", { name: "sessionStartPrompt" })).toBeInTheDocument();
    });

    it("cancels on Escape without calling Supabase", async () => {
      const user = userEvent.setup();
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);

      await openPrompt(user);
      await user.click(screen.getByRole("button", { name: "„Alter Name“ umbenennen" }));
      await user.type(screen.getByLabelText("Neuer Name für den Prompt"), " geändert");
      await user.keyboard("{Escape}");

      expect(update).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Alter Name" })).toBeInTheDocument();
    });

    it("does not rename to an empty title", async () => {
      const user = userEvent.setup();
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);

      await openPrompt(user);
      await user.click(screen.getByRole("button", { name: "„Alter Name“ umbenennen" }));
      await user.clear(screen.getByLabelText("Neuer Name für den Prompt"));
      await user.keyboard("{Enter}");

      expect(update).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Alter Name" })).toBeInTheDocument();
    });

    it("shows a toast and stays in rename mode when the update fails", async () => {
      update.mockReturnValue(writtenRow({ message: "fail" }));
      const user = userEvent.setup();
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);

      await openPrompt(user);
      await user.click(screen.getByRole("button", { name: "„Alter Name“ umbenennen" }));
      await user.type(screen.getByLabelText("Neuer Name für den Prompt"), " v2{Enter}");

      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "error" })));
      expect(screen.getByLabelText("Neuer Name für den Prompt")).toBeInTheDocument();
    });

    it("meldet auch, wenn der Prompt inzwischen gelöscht ist, und schreibt dann nichts", async () => {
      stored = null;
      const user = userEvent.setup();
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);

      await openPrompt(user);
      await user.click(screen.getByRole("button", { name: "„Alter Name“ umbenennen" }));
      await user.type(screen.getByLabelText("Neuer Name für den Prompt"), " v2{Enter}");

      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Umbenennen fehlgeschlagen" }))
      );
      expect(update).not.toHaveBeenCalled();
    });

    // #382: The card comes from an old tab, a different text stands in the row meanwhile (such as a new version from the chat, or a
    // removed key). Renaming must not write the old text back.
    it("benennt um, ohne einen anderswo geänderten Text zurückzusetzen, und zeigt ihn danach", async () => {
      stored = { prompt: "Fassung aus dem anderen Tab.", title: prompt.title };
      const user = userEvent.setup();
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);

      await openPrompt(user);
      await user.click(screen.getByRole("button", { name: "„Alter Name“ umbenennen" }));
      const input = screen.getByLabelText("Neuer Name für den Prompt");
      await user.clear(input);
      await user.type(input, "Neu{Enter}");

      await waitFor(() =>
        expect(update).toHaveBeenCalledWith({ outputs: { prompt: "Fassung aus dem anderen Tab.", title: "Neu" } })
      );
      expect(await screen.findByText("Fassung aus dem anderen Tab.", { selector: "pre" })).toBeInTheDocument();
      expect(screen.queryByText(prompt.content)).toBeNull();
    });
  });

  // A click on the delete icon used to remove the prompt at once, without confirmation and without undo. Project, file and memory all
  // ask through the same ConfirmDialog, here it was missing.
  describe("deleting", () => {
    it("does not delete on the first click, only after confirming", async () => {
      const chain = okWrite();
      del.mockReturnValue(chain);
      const user = userEvent.setup();
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);

      await openPrompt(user);
      await user.click(screen.getByRole("button", { name: "Prompt löschen" }));

      expect(del).not.toHaveBeenCalled();
      expect(screen.getByText("Alter Name")).toBeInTheDocument();
      expect(screen.getByRole("dialog", { name: "Prompt löschen?" })).toBeInTheDocument();
    });

    it("does nothing when the confirmation is cancelled", async () => {
      const chain = okWrite();
      del.mockReturnValue(chain);
      const user = userEvent.setup();
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);

      await openPrompt(user);
      await user.click(screen.getByRole("button", { name: "Prompt löschen" }));
      await user.click(screen.getByRole("button", { name: "Abbrechen" }));

      // AnimatePresence fades the dialog out rather than removing it instantly.
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(del).not.toHaveBeenCalled();
      expect(screen.getByText("Alter Name")).toBeInTheDocument();
    });

    it("deletes the prompt and shows a success toast once confirmed", async () => {
      const chain = okWrite();
      del.mockReturnValue(chain);
      const user = userEvent.setup();
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);

      await openPrompt(user);
      await user.click(screen.getByRole("button", { name: "Prompt löschen" }));
      await user.click(screen.getByRole("button", { name: "Endgültig löschen" }));

      expect(chain.eq).toHaveBeenCalledWith("id", "p1");
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "success" }));
      expect(refresh).toHaveBeenCalled();
      expect(screen.queryByText("Alter Name")).not.toBeInTheDocument();
    });

    it("shows an error toast and keeps the prompt listed when delete fails", async () => {
      del.mockReturnValue(failedWrite());
      const user = userEvent.setup();
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);

      await openPrompt(user);
      await user.click(screen.getByRole("button", { name: "Prompt löschen" }));
      await user.click(screen.getByRole("button", { name: "Endgültig löschen" }));

      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "error" }));
      expect(screen.getByText("Alter Name")).toBeInTheDocument();
    });
  });

  describe("Versionen an der Karte", () => {
    it("zeigt den Verlauf erst ab zwei Versionen", async () => {
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);
      const user = userEvent.setup();
      await openPrompt(user);
      await waitFor(() => expect(screen.getByText(prompt.content)).toBeInTheDocument());
      expect(screen.queryByRole("button", { name: /^Verlauf/ })).toBeNull();
    });

    it("übernimmt einen bearbeiteten Text in die Karte, der Verlauf zeigt die neue Zahl", async () => {
      versionRows = [
        { version: 1, content: "Erste Fassung.", created_at: prompt.createdAt },
        { version: 2, content: prompt.content, created_at: prompt.createdAt },
      ];
      // Editing writes update().eq().eq().select("id"); the third version stands in the database only when the answer arrives (delayed
      // as on the network). A reload before that would still see two.
      const written = {
        eq: () => written,
        select: () =>
          new Promise((resolve) =>
            setTimeout(() => {
              versionRows.push({ version: 3, content: "Neuer Text.", created_at: prompt.createdAt });
              resolve({ data: [{ id: "p1" }], error: null });
            }, 30)
          ),
      };
      update.mockReturnValue(written);
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);
      const user = userEvent.setup();
      await openPrompt(user);
      expect(await screen.findByRole("button", { name: "Verlauf (2 Versionen)" })).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Text von „Alter Name“ bearbeiten" }));
      const field = screen.getByLabelText("Text von „Alter Name“", { exact: true });
      await user.clear(field);
      await user.type(field, "Neuer Text.");
      await user.click(screen.getByRole("button", { name: "Als neue Version speichern" }));

      expect(update).toHaveBeenCalledWith({ outputs: { prompt: "Neuer Text.", title: "Alter Name" } });
      // A controlled <textarea> also carries its value as a text node: without `selector` the search would hit the editor's field while
      // it is open. The card's text is meant, and the editor is closed then.
      expect(await screen.findByText("Neuer Text.", { selector: "pre" })).toBeInTheDocument();
      expect(screen.queryByLabelText("Text von „Alter Name“", { exact: true })).toBeNull();
      expect(await screen.findByRole("button", { name: "Verlauf (3 Versionen)" })).toBeInTheDocument();
    });
  });

  // A shared prompt stands in its current version immediately under the link. Editing and restoring ask before keys and personal
  // details, also while the state is still loading or couldn't be read.
  describe("geteilter Prompt", () => {
    const KEY_TEXT = "Nutze den Key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789";
    const KEY_FINDING = "Sieht nach einem Schlüssel oder Passwort aus";

    async function startEditing(user: ReturnType<typeof userEvent.setup>, text: string) {
      await user.click(screen.getByRole("button", { name: "Text von „Alter Name“ bearbeiten" }));
      const field = screen.getByLabelText("Text von „Alter Name“", { exact: true });
      await user.clear(field);
      await user.type(field, text);
    }
    const saveButton = () => screen.getByRole("button", { name: "Als neue Version speichern" });
    beforeEach(() => {
      update.mockReturnValue(writtenRow());
    });

    it("fragt nach, wenn sich der Stand der Freigabe nicht lesen liess", async () => {
      fetchMock.mockImplementation(() => shareAnswer(null, false));
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);
      const user = userEvent.setup();
      await openPrompt(user);
      expect(await screen.findByText("Ob dieser Prompt geteilt ist, konnte ich gerade nicht prüfen.")).toBeInTheDocument();

      await startEditing(user, KEY_TEXT);
      await user.click(saveButton());
      expect(update).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent(KEY_FINDING);

      await user.click(screen.getByRole("button", { name: "Trotzdem speichern" }));
      expect(update).toHaveBeenCalledWith({ outputs: { prompt: KEY_TEXT, title: "Alter Name" } });
    });

    it("fragt nach, wenn Speichern vor der Antwort kommt", async () => {
      fetchMock.mockImplementation(() => new Promise(() => {}));
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);
      const user = userEvent.setup();
      await openPrompt(user);

      await startEditing(user, KEY_TEXT);
      await user.click(saveButton());
      expect(update).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent(KEY_FINDING);
    });

    it("weiss nach dem Teilen in derselben Karte, dass Bearbeiten öffentlich wird", async () => {
      fetchMock.mockImplementation((_url: string, init?: RequestInit) => shareAnswer(init?.method === "POST" ? TOKEN : null));
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);
      const user = userEvent.setup();
      await openPrompt(user);
      const share = screen.getByRole("button", { name: "Per Link teilen" });
      await waitFor(() => expect(share).toBeEnabled());

      await startEditing(user, KEY_TEXT);
      await user.click(share);
      await user.click(screen.getByRole("button", { name: "Link erstellen" }));
      expect(await screen.findByText(`${window.location.origin}/shared/${TOKEN}`)).toBeInTheDocument();
      expect(screen.getByText("Dieser Prompt ist geteilt: die neue Fassung steht sofort unter dem Link.")).toBeInTheDocument();

      await user.click(saveButton());
      expect(update).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent(KEY_FINDING);
    });

    it("stellt eine Fassung mit Schlüssel erst nach der Rückfrage wieder her", async () => {
      fetchMock.mockImplementation(() => shareAnswer(TOKEN));
      versionRows = [
        { version: 1, content: KEY_TEXT, created_at: prompt.createdAt },
        { version: 2, content: prompt.content, created_at: prompt.createdAt },
      ];
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);
      const user = userEvent.setup();
      await openPrompt(user);
      expect(await screen.findByText(`${window.location.origin}/shared/${TOKEN}`)).toBeInTheDocument();

      await user.click(await screen.findByRole("button", { name: "Verlauf (2 Versionen)" }));
      // The history loads the text of the old version only now, only then is there anything to restore.
      await user.click(await screen.findByRole("button", { name: "Version 1 wiederherstellen" }));
      expect(update).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent(KEY_FINDING);

      await user.click(screen.getByRole("button", { name: "Version 1 trotzdem wiederherstellen" }));
      expect(update).toHaveBeenCalledWith({ outputs: { prompt: KEY_TEXT, title: "Alter Name" } });
    });

    it("stellt bei einem nicht geteilten Prompt ohne Rückfrage wieder her", async () => {
      versionRows = [
        { version: 1, content: KEY_TEXT, created_at: prompt.createdAt },
        { version: 2, content: prompt.content, created_at: prompt.createdAt },
      ];
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);
      const user = userEvent.setup();
      await openPrompt(user);
      await waitFor(() => expect(screen.getByRole("button", { name: "Per Link teilen" })).toBeEnabled());

      await user.click(await screen.findByRole("button", { name: "Verlauf (2 Versionen)" }));
      await user.click(await screen.findByRole("button", { name: "Version 1 wiederherstellen" }));
      expect(update).toHaveBeenCalledWith({ outputs: { prompt: KEY_TEXT, title: "Alter Name" } });
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  // The page under the link shows the title as a heading: a new title with a key or personal details asks beforehand as long as the
  // prompt may be shared. Enter only asks, only "Trotzdem umbenennen" writes.
  describe("Umbenennen, solange der Prompt geteilt sein kann", () => {
    const KEY_TITLE = "Key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789";
    const PERSONAL_TITLE = "Angebot für Anna Muster, anna.muster@beispiel.ch";
    const nameField = () => screen.getByLabelText("Neuer Name für den Prompt");

    async function typeTitle(user: ReturnType<typeof userEvent.setup>, title: string) {
      await user.click(screen.getByRole("button", { name: "„Alter Name“ umbenennen" }));
      await user.clear(nameField());
      await user.type(nameField(), `${title}{Enter}`);
    }

    it("fragt bei einem geteilten Prompt vor einem Schlüssel im Titel nach, Enter bestätigt nicht", async () => {
      fetchMock.mockImplementation(() => shareAnswer(TOKEN));
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);
      const user = userEvent.setup();
      await openPrompt(user);
      expect(await screen.findByText(`${window.location.origin}/shared/${TOKEN}`)).toBeInTheDocument();

      await typeTitle(user, KEY_TITLE);
      expect(update).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent("Bitte prüf vorher: Sieht nach einem Schlüssel oder Passwort aus");
      expect(screen.queryByRole("button", { name: "Namen speichern" })).toBeNull();
      await user.keyboard("{Enter}");
      expect(update).not.toHaveBeenCalled();

      await user.click(screen.getByRole("button", { name: "Trotzdem umbenennen" }));
      expect(update).toHaveBeenCalledWith({ outputs: { prompt: prompt.content, title: KEY_TITLE } });
      expect(await screen.findByRole("button", { name: KEY_TITLE })).toBeInTheDocument();
    });

    it("fragt nach, wenn sich der Stand der Freigabe nicht lesen liess", async () => {
      fetchMock.mockImplementation(() => shareAnswer(null, false));
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);
      const user = userEvent.setup();
      await openPrompt(user);
      expect(await screen.findByText("Ob dieser Prompt geteilt ist, konnte ich gerade nicht prüfen.")).toBeInTheDocument();

      await typeTitle(user, PERSONAL_TITLE);
      expect(update).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent("Persönliche Angaben (an…@beispiel.ch)");

      await user.click(screen.getByRole("button", { name: "Trotzdem umbenennen" }));
      expect(update).toHaveBeenCalledWith({ outputs: { prompt: prompt.content, title: PERSONAL_TITLE } });
    });

    it("fragt nach, wenn Umbenennen vor der Antwort kommt", async () => {
      fetchMock.mockImplementation(() => new Promise(() => {}));
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);
      const user = userEvent.setup();
      await openPrompt(user);

      await typeTitle(user, PERSONAL_TITLE);
      expect(update).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent("Persönliche Angaben (an…@beispiel.ch)");
    });

    it("benennt einen privaten Prompt ohne Rückfrage um, auch mit Schlüssel im Titel", async () => {
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);
      const user = userEvent.setup();
      await openPrompt(user);
      await waitFor(() => expect(screen.getByRole("button", { name: "Per Link teilen" })).toBeEnabled());

      await typeTitle(user, KEY_TITLE);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(update).toHaveBeenCalledWith({ outputs: { prompt: prompt.content, title: KEY_TITLE } });
    });

    it("nimmt die Rückfrage beim Weitertippen zurück und fragt beim nächsten Enter neu", async () => {
      fetchMock.mockImplementation(() => shareAnswer(TOKEN));
      render(<SavedPromptList userId="u1" prompts={[prompt]} />);
      const user = userEvent.setup();
      await openPrompt(user);
      expect(await screen.findByText(`${window.location.origin}/shared/${TOKEN}`)).toBeInTheDocument();

      await typeTitle(user, PERSONAL_TITLE);
      expect(screen.getByRole("alert")).toBeInTheDocument();
      await user.type(nameField(), "!");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByRole("button", { name: "Namen speichern" })).toBeInTheDocument();

      await user.keyboard("{Enter}");
      expect(update).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent("Persönliche Angaben");
    });
  });
});
