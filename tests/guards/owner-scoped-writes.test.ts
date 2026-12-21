import { existsSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { moduleReferences, parse, resolveModule, walk } from "./parse-source";

// Pins CLAUDE.md's defense-in-depth rule:
//   "User-scoped queries: RLS scope + additionally explicit .eq("user_id", …)"
// RLS is and stays the actual barrier: nothing here is exploitable as long as the policies are right. That is exactly the point:
// the explicit filter term is the second line for the day a policy turns out too wide when editing. It had been forgotten at 9 of
// 14 write places, each time unnoticed because RLS covered the gap.
// Checked at file level, not per query: a file that imports the browser client (also through a relative path), writes with
// `.update(`, `.delete(` or `.upsert(` and names `user_id` nowhere in the code is the signal; the rest is review. Read with the
// parser (parse-source.ts), so a `user_id` in a comment doesn't count.

const ROOT = process.cwd();
const SRC = join(ROOT, "src");
const BROWSER_CLIENT = "src/shared/supabase/client";
const WRITES = new Set(["update", "delete", "upsert"]);

/** Writing files that need no `user_id`, with a reason. Every entry is a deliberate decision, no backlog. */
const EXEMPT: Record<string, string> = {
  // profiles.id IS the user ID (FK to auth.users). `.eq("id", userId)` is therefore already the owner narrowing, an additional user_id field doesn't exist on the table at all.
  "src/features/settings/components/settings-workspace.tsx": "profiles.id ist die User-ID",
  "src/features/settings/components/about-me.tsx": "profiles.id ist die User-ID",
  "src/shared/i18n/use-change-locale.ts": "profiles.id ist die User-ID",
};

/** Does the file write through the browser client, and does it name `user_id` in the code (name or string)? */
function clientWrites(file: string, text?: string): { writes: boolean; scoped: boolean } {
  const source = parse(file, text);
  const usesClient = moduleReferences(source).some(
    (ref) => ref.specifier !== null && resolveModule(file, ref.specifier) === BROWSER_CLIENT
  );
  let writes = false;
  let scoped = false;
  walk(source, (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && WRITES.has(node.expression.name.text)) {
      writes = true;
    }
    const named = ts.isIdentifier(node) || ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node);
    if (named && node.text.includes("user_id")) scoped = true;
  });
  return { writes: usesClient && writes, scoped };
}

function tsxFilesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return tsxFilesIn(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe("Eigentümer-Eingrenzung bei Client-Schreibzugriffen", () => {
  it("jede Datei, die über den Browser-Client schreibt, grenzt auf user_id ein", () => {
    // Only the browser client is meant. Server code runs behind checks of its own anyway and partly uses the admin client deliberately without RLS.
    const offenders = tsxFilesIn(SRC)
      .map((absolute) => relative(ROOT, absolute).replace(/\\/g, "/"))
      .filter((file) => {
        const { writes, scoped } = clientWrites(file);
        return writes && !scoped && !EXEMPT[file];
      });

    expect(
      offenders,
      "Diese Dateien schreiben über den Browser-Client, ohne irgendwo auf " +
        "user_id einzugrenzen. Entweder .eq(\"user_id\", …) ergänzen oder — wenn " +
        "die Tabelle die User-ID als Primärschlüssel führt — oben in EXEMPT " +
        "aufnehmen, mit Begründung:\n  " + offenders.join("\n  ")
    ).toEqual([]);
  });

  it("die Ausnahmeliste enthält keine Karteileichen", () => {
    // An exception for a file that doesn't exist or doesn't write at all only obscures how strict the rule really is.
    const stale = Object.keys(EXEMPT).filter((file) => !existsSync(join(ROOT, file)) || !clientWrites(file).writes);

    expect(stale, `Überflüssige EXEMPT-Einträge: ${stale.join(", ")}`).toEqual([]);
  });
});

describe("Eigentümer-Eingrenzung: der Scanner", () => {
  const client = `import { createClient } from "@/shared/supabase/client";\nconst supabase = createClient();\n`;
  const offends = (file: string, text: string) => {
    const { writes, scoped } = clientWrites(file, text);
    return writes && !scoped;
  };

  it("sieht auch upsert, einen relativen Import des Clients und ein user_id, das nur im Kommentar steht", () => {
    expect(offends("src/features/x/a.ts", client + `await supabase.from("t").upsert({ id });`)).toBe(true);
    expect(
      offends(
        "src/shared/i18n/a.ts",
        `import { createClient } from "../supabase/client";\nawait createClient().from("t").update({ a }).eq("id", id);`
      )
    ).toBe(true);
    expect(offends("src/features/x/a.ts", client + `// user_id grenzt RLS ein\nawait supabase.from("t").delete().eq("id", id);`)).toBe(true);
  });

  it("lässt eingegrenzte Schreibstellen, Lesezugriffe und Code ohne Browser-Client durch", () => {
    expect(offends("src/features/x/a.ts", client + `await supabase.from("t").update({ a }).eq("user_id", userId);`)).toBe(false);
    expect(offends("src/features/x/a.ts", client + `await supabase.from("t").upsert({ id, user_id: userId });`)).toBe(false);
    expect(offends("src/features/x/a.ts", client + `await supabase.from("t").select("id");`)).toBe(false);
    expect(offends("src/features/x/a.ts", `const params = new URLSearchParams();\nparams.delete("x");`)).toBe(false);
  });
});
