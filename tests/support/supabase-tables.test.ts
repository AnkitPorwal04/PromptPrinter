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
