import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { okWrite, failedWrite } from "@tests/support/supabase-query";
import { ProjectRail } from "./project-rail";
import { EMPTY_BRAIN_FACTS, type ProjectBrain } from "@/shared/lib/project-brain";

const IDLE_BRAIN: ProjectBrain = {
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

const refresh = vi.fn();
const toast = vi.fn();
const update = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

vi.mock("@/shared/ui/toast", () => ({
  useToast: () => ({ toast }),
}));

vi.mock("@/shared/supabase/client", () => ({
  createClient: () => ({
    from: () => ({ update }),
  }),
}));

function setup(overrides: Partial<React.ComponentProps<typeof ProjectRail>> = {}) {
  render(
    <ProjectRail
      projectId="proj-1"
      userId="user-1"
      projectType="software"
      initialInstructions="Ausgangslage"
      initialContext={{ notes: "Mobile first" }}
      files={[]}
      brain={IDLE_BRAIN}
      brainDigest="00000000"
      {...overrides}
    />
  );
}

describe("ProjectRail", () => {
  beforeEach(() => {
    refresh.mockReset();
    toast.mockReset();
    update.mockReset();
    update.mockReturnValue(okWrite());
  });

  it("does not persist on blur-sm when nothing changed", async () => {
    const user = userEvent.setup();
    setup();
    const textarea = screen.getByLabelText("Projekt-Anweisungen");
    await user.click(textarea);
    await user.tab();
    expect(update).not.toHaveBeenCalled();
  });

  it("persists only instructions on blur-sm when changed, Struktur is untouched", async () => {
    const chain = okWrite();
    update.mockReturnValue(chain);
    const user = userEvent.setup();
    setup();

    const textarea = screen.getByLabelText("Projekt-Anweisungen");
    await user.click(textarea);
    await user.type(textarea, "  mehr Kontext  ");
    await user.tab();

    // Exact match, not objectContaining: proves the write no longer carries
    // along the unrelated context column the way the old shared persist() did.
    expect(update).toHaveBeenCalledWith({ instructions: "Ausgangslage  mehr Kontext" });
    expect(chain.eq).toHaveBeenCalledWith("id", "proj-1");
    expect(await screen.findByText("Gespeichert")).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("persists only Struktur on blur, dropping blank fields, Anweisungen is untouched", async () => {
    const chain = okWrite();
    update.mockReturnValue(chain);
    const user = userEvent.setup();
    setup({ initialContext: {} });

    const frontendInput = screen.getByLabelText("Frontend");
    await user.click(frontendInput);
    await user.type(frontendInput, "Next.js");
    await user.tab();

    // Exact match: proves the write no longer carries along the Anweisungen
    // text the way the old shared persist() did.
    expect(update).toHaveBeenCalledWith({ context: { frontend: "Next.js" } });
  });

  it("shows the Struktur hint only while every field is still empty", async () => {
    const user = userEvent.setup();
    setup({ initialContext: {} });
    expect(screen.getByText(/Alles optional/)).toBeInTheDocument();

    await user.click(screen.getByLabelText("Frontend"));
    await user.type(screen.getByLabelText("Frontend"), "Next.js");
    expect(screen.queryByText(/Alles optional/)).not.toBeInTheDocument();
  });

  it("hides the Struktur hint when a field already carries content", () => {
    setup({ initialContext: { notes: "Mobile first" } });
    expect(screen.queryByText(/Alles optional/)).not.toBeInTheDocument();
  });

  it("shows the Struktur save indicator independently of Anweisungen's", async () => {
    update.mockReturnValue(okWrite());
    const user = userEvent.setup();
    setup({ initialContext: {} });

    const frontendInput = screen.getByLabelText("Frontend");
    await user.click(frontendInput);
    await user.type(frontendInput, "Next.js");
    await user.tab();

    // Only one indicator lights up (Struktur's), Anweisungen's stays idle
    // (SaveIndicator renders null for "idle"), so exactly one "status" node
    // exists at this point.
    const indicators = await screen.findAllByRole("status");
    expect(indicators).toHaveLength(1);
    expect(indicators[0]).toHaveTextContent("Gespeichert");
  });

  it("shows an error toast and indicator when persisting fails", async () => {
    update.mockReturnValue(failedWrite());
    const user = userEvent.setup();
    setup();

    const textarea = screen.getByLabelText("Projekt-Anweisungen");
    await user.click(textarea);
    await user.type(textarea, "geändert");
    await user.tab();

    expect(await screen.findByText("Fehler")).toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "error" }));
    expect(refresh).not.toHaveBeenCalled();
  });

  describe("Art des Projekts (#154)", () => {
    it("zeigt einem allgemeinen Projekt Zielgruppe, Ton und Hintergrund statt Frontend und Backend", () => {
      setup({ projectType: "general", initialContext: {} });
      expect(screen.getByLabelText("Zielgruppe")).toBeInTheDocument();
      expect(screen.getByLabelText("Ton")).toBeInTheDocument();
      expect(screen.getByLabelText("Hintergrund")).toBeInTheDocument();
      expect(screen.queryByLabelText("Frontend")).not.toBeInTheDocument();
      expect(screen.queryByLabelText("Datenbank")).not.toBeInTheDocument();
      expect(screen.getByRole("checkbox", { name: /Softwareprojekt/ })).not.toBeChecked();
    });

    it("zeigt einem Softwareprojekt die technischen Felder", () => {
      setup({ projectType: "software", initialContext: {} });
      expect(screen.getByLabelText("Frontend")).toBeInTheDocument();
      expect(screen.queryByLabelText("Zielgruppe")).not.toBeInTheDocument();
      expect(screen.getByRole("checkbox", { name: /Softwareprojekt/ })).toBeChecked();
    });

    it("behält ein technisches Feld mit Inhalt in einem allgemeinen Projekt", () => {
      setup({ projectType: "general", initialContext: { frontend: "Vue" } });
      expect(screen.getByLabelText("Frontend")).toHaveValue("Vue");
    });

    it("speichert den Wechsel in projects.type, nur für den Besitzer, und blendet die Felder um", async () => {
      const chain = okWrite();
      update.mockReturnValue(chain);
      const user = userEvent.setup();
      setup({ projectType: "general", initialContext: {} });

      await user.click(screen.getByRole("checkbox", { name: /Softwareprojekt/ }));

      expect(update).toHaveBeenCalledWith({ type: "software" });
      expect(chain.calls).toEqual([
        ["id", "proj-1"],
        ["user_id", "user-1"],
      ]);
      expect(screen.getByLabelText("Frontend")).toBeInTheDocument();
      expect(screen.queryByLabelText("Zielgruppe")).not.toBeInTheDocument();
      expect(refresh).toHaveBeenCalled();
    });

    it("nimmt den Wechsel zurück und meldet es, wenn das Speichern scheitert", async () => {
      update.mockReturnValue(failedWrite());
      const user = userEvent.setup();
      setup({ projectType: "general", initialContext: {} });

      await user.click(screen.getByRole("checkbox", { name: /Softwareprojekt/ }));

      expect(await screen.findByLabelText("Zielgruppe")).toBeInTheDocument();
      expect(screen.queryByLabelText("Frontend")).not.toBeInTheDocument();
      expect(screen.getByRole("checkbox", { name: /Softwareprojekt/ })).not.toBeChecked();
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "error" }));
      expect(refresh).not.toHaveBeenCalled();
    });

    it("speichert Zielgruppe wie jedes andere Strukturfeld unter ihrem Schlüssel", async () => {
      const chain = okWrite();
      update.mockReturnValue(chain);
      const user = userEvent.setup();
      setup({ projectType: "general", initialContext: {} });

      const input = screen.getByLabelText("Zielgruppe");
      await user.click(input);
      await user.type(input, "Spitäler");
      await user.tab();

      expect(update).toHaveBeenCalledWith({ context: { audience: "Spitäler" } });
    });
  });

  // The memory is the rail's first card, not the fourth at the very bottom.
  it("puts the project memory first in the rail", () => {
    setup();
    const rail = screen.getByRole("complementary", { name: "Projekt-Kontext" });
    expect(rail.firstElementChild).toHaveAttribute("aria-label", "Projekt-Gedächtnis");
  });
});
