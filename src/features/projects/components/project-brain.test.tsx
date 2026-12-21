import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ProjectBrainCard } from "./project-brain";
import {
  BRAIN_ANALYZING_TIMEOUT_MS,
  EMPTY_BRAIN_FACTS,
  type ProjectBrain,
} from "@/shared/lib/project-brain";

const refresh = vi.fn();
const toast = vi.fn();
const fetchMock = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/shared/ui/toast", () => ({ useToast: () => ({ toast }) }));

const IDLE: ProjectBrain = {
  status: "idle",
  facts: EMPTY_BRAIN_FACTS,
  repoUrl: null,
  sources: [],
  sourceDigest: null,
  model: null,
  errorCode: null,
  analyzedAt: null,
  updatedAt: new Date(0).toISOString(),
};

const READY: ProjectBrain = {
  ...IDLE,
  status: "ready",
  facts: {
    ...EMPTY_BRAIN_FACTS,
    summary: "Eine Next.js-App mit Supabase.",
    framework: "Next.js 15 (App Router)",
    language: "TypeScript (strict)",
    stack: ["Supabase", "Tailwind"],
    confidence: "high",
  },
  sources: [{ kind: "file", name: "package.json" }],
  sourceDigest: "aaaa1111",
  model: "glm-4.5-air",
  analyzedAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function setup(overrides: Partial<React.ComponentProps<typeof ProjectBrainCard>> = {}) {
  render(
    <ProjectBrainCard
      projectId="proj-1"
      brain={IDLE}
      currentDigest="aaaa1111"
      sourceCount={2}
      kind="software"
      {...overrides}
    />
  );
}

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response;
}

describe("ProjectBrainCard", () => {
  beforeEach(() => {
    refresh.mockReset();
    toast.mockReset();
    fetchMock.mockReset().mockResolvedValue(jsonResponse({ status: "ready" }));
    vi.stubGlobal("fetch", fetchMock);
  });

  it("explains what it does before it has ever run", () => {
    setup();
    expect(screen.getByRole("button", { name: /Projekt analysieren/ })).toBeEnabled();
    expect(screen.getByText(/öffentliches GitHub-Repo/)).toBeInTheDocument();
  });

  describe("allgemeines Projekt (#154)", () => {
    it("bietet kein GitHub-Repository an und erklärt es mit Texten statt Repo", () => {
      setup({ kind: "general" });
      expect(screen.queryByLabelText(/GitHub-Repository/)).not.toBeInTheDocument();
      expect(screen.queryByText(/öffentliches GitHub-Repo/)).not.toBeInTheDocument();
      expect(screen.getByText(/Lebenslauf oder Vereinsstatuten/)).toBeInTheDocument();
    });

    it("zeigt ein schon hinterlegtes Repository weiter, damit es entfernbar bleibt", () => {
      setup({ kind: "general", brain: { ...IDLE, repoUrl: "https://github.com/a/b" } });
      expect(screen.getByLabelText(/GitHub-Repository/)).toHaveValue("https://github.com/a/b");
    });

    it("ohne Dateien sagt der Hinweis nichts von einem Repository", () => {
      setup({ kind: "general", sourceCount: 0 });
      expect(screen.getByText("Lade zuerst Dateien hoch.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Projekt analysieren/ })).toBeDisabled();
    });

    it("zeigt Eckdaten und Zielgruppe aus der Analyse", async () => {
      const user = userEvent.setup();
      setup({
        kind: "general",
        brain: {
          ...READY,
          facts: {
            ...EMPTY_BRAIN_FACTS,
            summary: "Bewerbung als Pflegefachfrau.",
            audience: "Personalabteilungen von Spitälern",
            tone: "sachlich, per Sie",
            keyFacts: ["Diplom 2019", "Bern"],
            confidence: "medium",
          },
        },
      });
      const facts = screen.getByRole("list", { name: "Eckdaten" });
      expect(within(facts).getByText("Diplom 2019")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: /Details/ }));
      expect(screen.getByText("Zielgruppe")).toBeInTheDocument();
      expect(screen.getByText("Personalabteilungen von Spitälern")).toBeInTheDocument();
      expect(screen.getByText("sachlich, per Sie")).toBeInTheDocument();
    });
  });

  it("shows the detected facts once ready", () => {
    setup({ brain: READY });
    expect(screen.getByText("Eine Next.js-App mit Supabase.")).toBeInTheDocument();
    expect(screen.getByText("Supabase")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Neu analysieren/ })).toBeInTheDocument();
  });

  // The card is first in the rail: when finished it stays compact, the single fields unfold only on request.
  it("keeps the single fields behind Details until asked", async () => {
    setup({ brain: READY });
    expect(screen.queryByText("Next.js 15 (App Router)")).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.getByRole("button", { name: "Details" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Next.js 15 (App Router)")).toBeInTheDocument();
    expect(screen.getByText("TypeScript (strict)")).toBeInTheDocument();
  });

  describe("Status neben der Ueberschrift", () => {
    it("says active when the brain is ready and current", () => {
      setup({ brain: READY, currentDigest: "aaaa1111" });
      expect(screen.getByText("aktiv")).toBeInTheDocument();
    });

    it("says outdated when the sources changed", () => {
      setup({ brain: READY, currentDigest: "bbbb2222" });
      expect(screen.getByText("veraltet")).toBeInTheDocument();
      expect(screen.queryByText("aktiv")).not.toBeInTheDocument();
    });

    it("shows no status before the first analysis", () => {
      setup();
      expect(screen.queryByText("aktiv")).not.toBeInTheDocument();
      expect(screen.queryByText("veraltet")).not.toBeInTheDocument();
    });
  });

  // A result derived from a single README shouldn't look like one from package.json plus migrations.
  it("surfaces how well-grounded the result is", () => {
    setup({ brain: READY });
    expect(screen.getByText(/gut belegt/)).toBeInTheDocument();

    screen.getByText(/gut belegt/).remove();
    setup({ brain: { ...READY, facts: { ...READY.facts, confidence: "low" } } });
    expect(screen.getByText(/unsicher/)).toBeInTheDocument();
  });

  it("cannot be started when there is nothing to read", () => {
    setup({ sourceCount: 0 });
    expect(screen.getByRole("button", { name: /Projekt analysieren/ })).toBeDisabled();
    expect(screen.getByText(/Lade zuerst Dateien hoch/)).toBeInTheDocument();
  });

  it("can be started with only a repository, before any upload", async () => {
    setup({ sourceCount: 0 });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/GitHub-Repository/), "github.com/acme/app");
    expect(screen.getByRole("button", { name: /Projekt analysieren/ })).toBeEnabled();
  });

  it("posts the repository url and refreshes on success", async () => {
    setup();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/GitHub-Repository/), "github.com/acme/app");
    await user.click(screen.getByRole("button", { name: /Projekt analysieren/ }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/proj-1/brain",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ repoUrl: "github.com/acme/app" }),
      })
    );
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "success" }));
  });

  it("sends null when the repository field was cleared", async () => {
    setup({ brain: { ...READY, repoUrl: "https://github.com/acme/app" } });
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText(/GitHub-Repository/));
    await user.click(screen.getByRole("button", { name: /Neu analysieren/ }));

    // On appearing the card first asks for the repo's state (#244), the analysis is the POST.
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(String(post?.[1].body)).toBe(JSON.stringify({ repoUrl: null }));
  });

  it("shows the server's own message when the analysis is refused", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ code: "repo_not_found", detail: "Das Repository konnte nicht gelesen werden." }, 502)
    );
    setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Projekt analysieren/ }));

    expect(await screen.findByText(/Das Repository konnte nicht gelesen werden/)).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("translates a bare error code when the server sent no message", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ code: "repo_rate_limited" }, 502));
    setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Projekt analysieren/ }));
    expect(await screen.findByText(/GitHub lässt gerade keine weiteren Abfragen zu/)).toBeInTheDocument();
  });

  it("reports a stored failure from an earlier run", () => {
    setup({ brain: { ...IDLE, status: "failed", errorCode: "repo_empty" } });
    expect(screen.getByText(/keine analysierbaren Dateien/)).toBeInTheDocument();
  });

  describe("laufende Analyse", () => {
    const analyzing: ProjectBrain = {
      ...IDLE,
      status: "analyzing",
      updatedAt: new Date().toISOString(),
    };

    it("shows progress", () => {
      setup({ brain: analyzing });
      expect(screen.getByText(/Ich lese mich gerade ein/)).toBeInTheDocument();
    });

    // The route never checks the stored status and deliberately allows "Analyse again" at any time (no job system in the project): the
    // controls must not hang on a leftover "analyzing", which without a cron cleaner can stand for up to 10 minutes when a request
    // breaks off. That would block an immediate new attempt for a span the server itself never asked for, and leave all project chats
    // without memory for that long.
    it("keeps the controls usable even while a run looks like it might still be in progress", () => {
      setup({ brain: analyzing });
      expect(screen.getByLabelText(/GitHub-Repository/)).toBeEnabled();
      expect(screen.getByRole("button", { name: /Projekt analysieren/ })).toBeEnabled();
    });

    it("only locks the controls while THIS component has its own request in flight", async () => {
      fetchMock.mockReturnValue(new Promise(() => {})); // never resolves, on purpose
      setup({ brain: analyzing });
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: /Projekt analysieren/ }));
      expect(await screen.findByRole("button", { name: /Analysiere/ })).toBeDisabled();
      expect(screen.getByLabelText(/GitHub-Repository/)).toBeDisabled();
    });

    // The analysis runs synchronously in the route; if the request breaks off, the status stays and the process that should clean it up
    // is exactly the one that's gone. The display (no longer the controls, see above) decides on the passage of time.
    it("clears the progress panel once a stuck run is old enough", () => {
      setup({
        brain: {
          ...analyzing,
          updatedAt: new Date(Date.now() - BRAIN_ANALYZING_TIMEOUT_MS - 1000).toISOString(),
        },
      });
      expect(screen.getByRole("button", { name: /Projekt analysieren/ })).toBeEnabled();
      expect(screen.queryByText(/Ich lese mich gerade ein/)).not.toBeInTheDocument();
    });

    // The button hangs on `blocked`, but the hint below it must too (not on `running`): without sources of their own AND a leftover
    // "analyzing" the button would show neither the spinner (that hangs on `blocked`, not `running`) nor the hint explaining why it is
    // disabled.
    it("still explains a missing-sources state even while a stuck run looks like it might be in progress", () => {
      setup({ brain: analyzing, sourceCount: 0 });
      expect(screen.getByRole("button", { name: /Projekt analysieren/ })).toBeDisabled();
      expect(screen.getByText(/Lade zuerst Dateien hoch/)).toBeInTheDocument();
    });
  });

  describe("veraltete Quellen", () => {
    it("says so when the sources changed since the analysis", () => {
      setup({ brain: READY, currentDigest: "bbbb2222" });
      expect(screen.getByText(/haben sich deine Quellen geändert/)).toBeInTheDocument();
    });

    it("stays quiet when nothing changed", () => {
      setup({ brain: READY, currentDigest: "aaaa1111" });
      expect(screen.queryByText(/haben sich deine Quellen geändert/)).not.toBeInTheDocument();
    });

    it("never calls a never-analysed brain stale", () => {
      setup({ brain: IDLE, currentDigest: "bbbb2222" });
      expect(screen.queryByText(/haben sich deine Quellen geändert/)).not.toBeInTheDocument();
    });
  });

  describe("Loeschen", () => {
    it("asks before discarding what was learned", async () => {
      setup({ brain: READY });
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Gedächtnis löschen" }));

      expect(await screen.findByRole("dialog", { name: "Gedächtnis löschen?" })).toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("deletes only after confirmation", async () => {
      setup({ brain: READY });
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Gedächtnis löschen" }));
      // Search inside the dialog: the trigger in the card and the confirm button have the same name. On screen that is harmless (the
      // dialog traps focus), in the test the scoping is needed.
      const dialog = await screen.findByRole("dialog", { name: "Gedächtnis löschen?" });
      await user.click(within(dialog).getByRole("button", { name: "Gedächtnis löschen" }));

      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(fetchMock).toHaveBeenCalledWith("/api/projects/proj-1/brain", { method: "DELETE" });
    });

    it("offers no delete button when there is nothing to delete", () => {
      setup({ brain: IDLE });
      expect(screen.queryByRole("button", { name: "Gedächtnis löschen" })).not.toBeInTheDocument();
    });
  });
});

// #244: hint when the analysed repo has changed.
describe("ProjectBrainCard: Repo-Hinweis", () => {
  const statusCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/brain/status"));
  let n = 0;
  const withRepo = (extra: Partial<ProjectBrain> = {}): ProjectBrain => ({
    ...READY,
    repoUrl: "https://github.com/o/r",
    analyzedAt: `2026-11-01T11:00:${String(n++).padStart(2, "0")}.000Z`,
    ...extra,
  });

  beforeEach(() => {
    refresh.mockReset();
    fetchMock.mockReset().mockResolvedValue(jsonResponse({ stale: true }));
    vi.stubGlobal("fetch", fetchMock);
  });

  it("zeigt den Hinweis mit dem Knopf 'Neu analysieren', wenn das Repo weitergezogen ist", async () => {
    setup({ brain: withRepo() });
    expect(await screen.findByText("Das Repo hat sich seit der Analyse vielleicht geändert.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Neu analysieren/ })).toBeEnabled();
    expect(statusCalls()).toHaveLength(1);
  });

  it("fragt ohne hinterlegtes Repo nicht", () => {
    setup({ brain: { ...READY, analyzedAt: "2026-11-01T11:30:00.000Z" } });
    expect(statusCalls()).toHaveLength(0);
  });

  it("fragt vor der ersten Analyse nicht", () => {
    setup({ brain: { ...IDLE, repoUrl: "https://github.com/o/r" } });
    expect(statusCalls()).toHaveLength(0);
  });

  it("zeigt bei geänderten Dateien nur den Hinweis zu den Quellen, ohne zusätzlich zu fragen", () => {
    setup({ brain: withRepo(), currentDigest: "bbbb2222" });
    expect(screen.getByText("Seit der Analyse haben sich deine Quellen geändert.")).toBeInTheDocument();
    expect(statusCalls()).toHaveLength(0);
  });

  it("zeigt bei unverändertem Repo nichts", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ stale: false }));
    setup({ brain: withRepo() });
    await waitFor(() => expect(statusCalls()).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByText(/Repo hat sich/)).not.toBeInTheDocument();
  });
});
