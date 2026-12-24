import { describe, expect, it } from "vitest";
import { tablesClient } from "./supabase-tables";

// The page tests rely on the reproduction delivering only the named columns like PostgREST: otherwise a column forgotten in the `select` would go unnoticed there.
const row = { id: "c-1", title: "Chat", user_id: "user-1", messages: [{ count: 2 }] };
const client = () => tablesClient({ tables: { conversations: [row] } });

describe("tablesClient: Spalten", () => {
  it.each([
    ["id, title", { id: "c-1", title: "Chat" }],
    ["id, messages(count)", { id: "c-1", messages: [{ count: 2 }] }],
    ["id, messages!inner(count, role), title", { id: "c-1", messages: [{ count: 2 }], title: "Chat" }],
    // `title` and `user_id` in the parenthesis are columns of the nested table, not of this one.
    ["id, messages(count, title, user_id, role)", { id: "c-1", messages: [{ count: 2 }] }],
    ["*", row],
    ["id, fehlt", { id: "c-1" }],
  ])("select(%j) liefert nur diese", async (columns, expected) => {
    const { data } = await client().from("conversations").select(columns);
    expect(data).toStrictEqual([expected]);
  });

  it("kappt auch bei maybeSingle, und filtert nach einer Spalte, die nicht gewählt ist", async () => {
    const result = await client().from("conversations").select("title").eq("user_id", "user-1").maybeSingle();
    expect(result.data).toStrictEqual({ title: "Chat" });
  });
});

describe("tablesClient: Text aus einer JSON-Spalte", () => {
  const prompts = () =>
    tablesClient({ tables: { t: [{ id: "1", outputs: { title: "Brief", prompt: "Lang" } }, { id: "2", outputs: {} }] } }).from("t");

  it("liefert nur den gewählten Schlüssel unter seinem Namen, null wenn er fehlt", async () => {
    const { data } = await prompts().select("id, title:outputs->>title");
    expect(data).toStrictEqual([{ id: "1", title: "Brief" }, { id: "2", title: null }]);
  });

  it("filtert danach, eine Zeile ohne den Schlüssel passt nie", async () => {
    const { data } = await prompts().select("id").ilike("outputs->>title", "%");
    expect(data).toStrictEqual([{ id: "1" }]);
  });
});

describe("tablesClient: ilike", () => {
  it.each([
    ["%plan%", "Mein PLAN heute", true],
    ["plan", "Mein Plan", false],
    ["%50\\%%", "50% Rabatt", true],
    ["%50\\%%", "500 Rabatt", false],
    ["%a_b%", "axb", true],
    ["%a_b%", "ab", false],
    ["%a\\_b%", "a_b", true],
    ["%a\\_b%", "axb", false],
    ["%c\\\\d%", "c\\d", true],
    ["%c\\\\d%", "cd", false],
    // PostgREST turns every star into `%`, an escaped one into a literal percent sign.
    ["a*c", "abbbc", true],
    ["%a\\*c%", "a%c", true],
    ["%a\\*c%", "a*c", false],
    ["%(a).[b]+?^$|{c}%", "x(a).[b]+?^$|{c}y", true],
    ["%a.c%", "abc", false],
    ["%a%c%", "a\nc", true],
  ])("%j auf %j: %s", async (pattern, title, found) => {
    const { data } = await tablesClient({ tables: { t: [{ title }] } }).from("t").select("title").ilike("title", pattern);
    expect(data).toHaveLength(found ? 1 : 0);
  });
});
