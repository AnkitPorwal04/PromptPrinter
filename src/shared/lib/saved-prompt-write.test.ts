import { describe, expect, it, vi } from "vitest";
import { writeSavedPrompt } from "./saved-prompt-write";

type Answer = { data: unknown; error: { message: string } | null };

/** `saved_prompts` with one row: `read` answers the read, `written` the `.select("id")` after the update. */
function table(read: Answer, written: Answer = { data: [{ id: "p1" }], error: null }) {
  const update = vi.fn();
  const filters: [string, unknown][] = [];
  const chain = {
    eq: (column: string, value: unknown) => {
      filters.push([column, value]);
      return chain;
    },
    maybeSingle: async () => read,
    select: async () => written,
  };
  const client = {
    from: () => ({
      select: () => chain,
      update: (row: unknown) => {
        update(row);
        return chain;
      },
    }),
  };
  return { client: client as unknown as Parameters<typeof writeSavedPrompt>[0], update, filters };
}

const row = (outputs: Record<string, unknown>): Answer => ({ data: { outputs }, error: null });
const target = { id: "p1", userId: "u1" };

describe("writeSavedPrompt", () => {
  it("ändert nur die genannten Felder an der frisch gelesenen Zeile, nur für das Konto", async () => {
    const { client, update, filters } = table(row({ prompt: "Text von eben.", title: "Brief", notiz: "bleibt" }));

    const result = await writeSavedPrompt(client, { ...target, patch: { title: "Neuer Titel" } });

    expect(update).toHaveBeenCalledWith({ outputs: { prompt: "Text von eben.", title: "Neuer Titel", notiz: "bleibt" } });
    expect(result).toEqual({ status: "written", prompt: "Text von eben.", title: "Neuer Titel" });
    // Read and write both narrow to the row and the account.
    expect(filters).toEqual([
      ["id", "p1"],
      ["user_id", "u1"],
      ["id", "p1"],
      ["user_id", "u1"],
    ]);
  });

  it("schreibt, wenn der Text noch der erwartete ist, und behält den Titel der Zeile", async () => {
    const { client, update } = table(row({ prompt: "Alt.", title: "Inzwischen umbenannt" }));

    const result = await writeSavedPrompt(client, { ...target, patch: { prompt: "Neu." }, expectedPrompt: "Alt." });

    expect(update).toHaveBeenCalledWith({ outputs: { prompt: "Neu.", title: "Inzwischen umbenannt" } });
    expect(result).toEqual({ status: "written", prompt: "Neu.", title: "Inzwischen umbenannt" });
  });

  it("schreibt nichts, wenn der Text inzwischen ein anderer ist", async () => {
    const { client, update } = table(row({ prompt: "Anderswo geändert.", title: "Brief" }));

    const result = await writeSavedPrompt(client, { ...target, patch: { prompt: "Neu." }, expectedPrompt: "Alt." });

    expect(result).toEqual({ status: "changed" });
    expect(update).not.toHaveBeenCalled();
  });

  it.each<[string, Answer]>([
    ["die Zeile fehlt", { data: null, error: null }],
    ["das Lesen scheitert", { data: null, error: { message: "nope" } }],
  ])("schreibt nichts, wenn %s", async (_case, read) => {
    const { client, update } = table(read);

    expect(await writeSavedPrompt(client, { ...target, patch: { title: "T" } })).toEqual({ status: "failed" });
    expect(update).not.toHaveBeenCalled();
  });

  it.each<[string, Answer]>([
    ["das Schreiben scheitert", { data: null, error: { message: "nope" } }],
    ["das Schreiben keine Zeile trifft", { data: [], error: null }],
  ])("meldet einen Fehler, wenn %s", async (_case, written) => {
    const { client } = table(row({ prompt: "Alt.", title: "Brief" }), written);

    expect(await writeSavedPrompt(client, { ...target, patch: { title: "T" } })).toEqual({ status: "failed" });
  });
});
