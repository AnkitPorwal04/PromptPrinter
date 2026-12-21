import ts from "typescript";
import { describe, expect, it } from "vitest";
import { EXPORT_EXCLUDED_TABLES, EXPORT_SECTIONS, TERMINAL_SESSIONS_SECTION } from "@/server/account-export";
import { parse } from "./parse-source";

// #388: the data export (src/server/account-export.ts) should contain everything that belongs to a user. Every table from
// database.types.ts with a column user_id is therefore either a section of the export or stands with a reason in
// EXPORT_EXCLUDED_TABLES. If a table is added (after a migration the types are rewritten, docs/SETUP.md, "Database types"), this
// test trips until it stands in one of the two places. The comparison of the types with the migrations' schema is done by the CI in e2e.yml.

const TYPES = "src/shared/supabase/database.types.ts";

const nameOf = (name: ts.PropertyName) =>
  ts.isIdentifier(name) || ts.isStringLiteralLike(name) ? name.text : name.getText();

/** The type of a property of a type literal, `undefined` if there is none. */
function property(node: ts.TypeNode | undefined, name: string): ts.TypeNode | undefined {
  if (!node || !ts.isTypeLiteralNode(node)) return undefined;
  const member = node.members.find((m) => ts.isPropertySignature(m) && nameOf(m.name) === name);
  return member && ts.isPropertySignature(member) ? member.type : undefined;
}

/** Every table in Database["public"]["Tables"], with the columns of its row. */
function tables(): { table: string; columns: string[] }[] {
  const source = parse(TYPES);
  const database = source.statements.find(
    (s): s is ts.TypeAliasDeclaration => ts.isTypeAliasDeclaration(s) && s.name.text === "Database"
  );
  const all = property(property(database?.type, "public"), "Tables");
  if (!all || !ts.isTypeLiteralNode(all)) throw new Error(`Database["public"]["Tables"] fehlt in ${TYPES}`);
  return all.members.filter(ts.isPropertySignature).map((member) => {
    const row = property(member.type, "Row");
    const columns = row && ts.isTypeLiteralNode(row) ? row.members.filter(ts.isPropertySignature).map((c) => nameOf(c.name)) : [];
    return { table: nameOf(member.name), columns };
  });
}

const userTables = () => tables().filter((t) => t.columns.includes("user_id")).map((t) => t.table);
const exported = () => [...EXPORT_SECTIONS.map((s) => s.table as string), TERMINAL_SESSIONS_SECTION.table];
const excluded = () => Object.keys(EXPORT_EXCLUDED_TABLES);

describe("Datenexport: jede Tabelle eines Nutzers", () => {
  it("liest die Tabellen und ihre Spalten wirklich aus database.types.ts", () => {
    expect(userTables()).toEqual(expect.arrayContaining(["messages", "prompt_shares", "cli_sessions", "saved_prompts"]));
    // The account itself hangs on profiles.id, not on user_id; it is the section "account". Every other table without user_id should
    // stand out here: if it does belong to a user (say through owner_id), it belongs in the export.
    expect(tables().filter((t) => !t.columns.includes("user_id")).map((t) => t.table)).toEqual(["profiles"]);
  });

  it("ist ein Abschnitt des Exports oder mit Grund ausgenommen", () => {
    const missing = userTables().filter((table) => !exported().includes(table) && !excluded().includes(table));
    expect(
      missing,
      "In EXPORT_SECTIONS aufnehmen oder in EXPORT_EXCLUDED_TABLES mit Grund ausnehmen (src/server/account-export.ts)"
    ).toEqual([]);
  });

  it("nimmt nur Tabellen aus, die es gibt und die der Export nicht doch liest", () => {
    for (const table of excluded()) {
      expect(userTables(), table).toContain(table);
      expect(exported(), table).not.toContain(table);
    }
  });

  it("nennt für jede Ausnahme einen Grund", () => {
    for (const [table, reason] of Object.entries(EXPORT_EXCLUDED_TABLES)) {
      expect(reason?.trim().length ?? 0, table).toBeGreaterThan(20);
    }
  });
});
