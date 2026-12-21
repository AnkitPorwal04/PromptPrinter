import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Which routes may accept a request with `Authorization: Bearer` (the command line's sign-in). The bearer way is a second door
// next to the cookie: whoever uses it has no session cookie, no SameSite protection and no origin check. So it belongs only where a
// command line has to do something, and every further route is a decision, not a habit. The guard reads the source tree for the
// two ways of reading the header (createClientForRequest, bearerToken) and demands an entry with a reason for every hit. The chat
// is the first, the sign-out the second (it needs the token itself to end exactly this session); it comes with the routes under api/cli.

const ROOT = process.cwd();

/** Files that may use the bearer way, each with a reason. */
const ALLOWED: Record<string, string> = {
  "src/app/api/chat/gate.ts": "der Chat ist das Ziel der Kommandozeile (createClientForRequest)",
  "src/app/api/cli/logout/route.ts": "beendet genau die Sitzung, deren Token mitkommt (bearerToken)",
  "src/app/api/cli/me/route.ts": "nennt dem Terminal Konto, Plan und ob der nächste Zug laufen kann, nur lesend",
  "src/app/api/cli/prompts/route.ts": "listet dem MCP-Server des Terminals die gespeicherten Prompts des Kontos, nur lesend",
  "src/app/api/cli/prompts/[id]/route.ts": "gibt dem MCP-Server des Terminals einen gespeicherten Prompt des Kontos, nur lesend",
  "src/server/security/request-origin.ts": "nimmt Bearer von der Herkunftsprüfung aus, liest das Token nicht",
};

/** Here the two ways are defined. */
const DEFINITIONS = new Set(["src/server/supabase/server.ts", "src/server/supabase/bearer.ts"]);

function sourceFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(rel);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [rel] : [];
  });
}

const files = sourceFiles("src").map((file) => ({
  path: relative(ROOT, file).replaceAll("\\", "/"),
  text: readFileSync(file, "utf8"),
}));

const USES_BEARER = /\b(createClientForRequest|bearerToken)\b|headers\.get\(\s*["']authorization["']\s*\)/i;

describe("Bearer-Routen", () => {
  it("nur die eingetragenen Dateien lesen den Authorization-Kopf", () => {
    const offenders = files
      .filter((file) => !DEFINITIONS.has(file.path) && USES_BEARER.test(file.text))
      .map((file) => file.path)
      .filter((path) => !ALLOWED[path]);
    expect(
      offenders,
      "Diese Dateien nutzen den Bearer-Weg, ohne in ALLOWED zu stehen. Eine Route, die ihn annimmt, " +
        "ist eine Entscheidung (kein Cookie, keine Origin-Prüfung): eintragen, mit Grund, oder " +
        "createClient() nehmen:\n  " +
        offenders.join("\n  ")
    ).toEqual([]);
  });

  it("jeder Eintrag der Liste nutzt den Bearer-Weg wirklich noch", () => {
    const stale = Object.keys(ALLOWED).filter((path) => {
      const file = files.find((f) => f.path === path);
      return !file || !USES_BEARER.test(file.text);
    });
    expect(stale, `Überflüssige Einträge: ${stale.join(", ")}`).toEqual([]);
  });

  it("der Authorization-Kopf wird nur in den beiden Definitionen direkt gelesen", () => {
    const direct = files
      .filter((file) => /headers\.get\(\s*["']authorization["']\s*\)/i.test(file.text))
      .map((file) => file.path)
      .filter((path) => !DEFINITIONS.has(path));
    expect(direct, "den Kopf liest bearerToken(), nicht jede Route für sich").toEqual([]);
  });
});
