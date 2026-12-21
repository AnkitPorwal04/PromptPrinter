import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestT } from "@/server/i18n";
import { readTranscript } from "./gate";

// Contract of the input check (zod 4): what the chat turn returns for every history, either the answer (status code and the WHOLE
// answer: German text, field paths, messages from zod) or the checked history itself (trimmed, clamped, with discarded IDs). The
// cases stand in gate.validation.cases.json, recorded against zod 3.25.76 (`RECORD_VALIDATION=1 npx vitest run <this file>`). The
// strictness of `.uuid()` is pinned here too (loose UUIDs stay valid).

vi.mock("@/server/supabase/server", () => ({ createClient: async () => null }));
vi.mock("@/server/supabase/admin", () => ({ createAdminClient: () => null }));

const CASES_FILE = fileURLToPath(new URL("./gate.validation.cases.json", import.meta.url));
type Case = { name: string; body: unknown; raw?: string; result?: unknown };
const recorded: Case[] = JSON.parse(readFileSync(CASES_FILE, "utf8"));

// The cases are recorded against the German dictionary: the cookie selects it, without it the route answers in English.
function request(c: Case) {
  return new Request("https://promptprinter.app/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "pp-locale=de" },
    body: c.raw !== undefined ? c.raw : JSON.stringify(c.body),
  });
}

async function outcome(c: Case) {
  const req = request(c);
  const result = await readTranscript(req, requestT(req).t.api, "de");
  if (result instanceof Response) return { kind: "response", status: result.status, response: await result.json() };
  return { kind: "parsed", data: JSON.parse(JSON.stringify(result)) };
}

beforeEach(() => vi.clearAllMocks());

describe("readTranscript (POST /api/chat, Schritt 2): Ergebnis je Verlauf (Vertrag)", () => {
  if (process.env.RECORD_VALIDATION === "1") {
    it("nimmt die Ergebnisse auf", async () => {
      const out: Case[] = [];
      for (const c of recorded) {
        out.push({ name: c.name, body: c.body, ...(c.raw !== undefined ? { raw: c.raw } : {}), result: await outcome(c) });
      }
      writeFileSync(CASES_FILE, JSON.stringify(out, null, 2) + "\n");
    });
    return;
  }

  for (const c of recorded) {
    it(c.name, async () => {
      expect(await outcome(c)).toEqual(c.result);
    });
  }

  it("hat Fälle (der Vertrag ist nicht leer)", () => {
    expect(recorded.length).toBeGreaterThanOrEqual(85);
  });
});
