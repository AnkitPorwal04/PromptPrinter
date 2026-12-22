import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  collectAttachmentPaths: vi.fn(),
  removeStoredObjects: vi.fn(),
  storeAttachments: vi.fn(),
}));
const captureError = vi.hoisted(() => vi.fn());
vi.mock("@/features/chat/lib/attachment-store", () => store);
vi.mock("@/shared/lib/observability", () => ({ captureError }));

import {
  completeTurn,
  dropReplacedReply,
  dropSupersededMessages,
  openTurn,
  rollbackTurn,
} from "@/features/chat/lib/chat-persistence";
import { MAX_ASSISTANT_MESSAGE_CHARS } from "@/shared/lib/chat-limits";

// The route test covers the turn as a whole. Here is what the database can answer in between: errors, no rows, thrown exceptions.

type Answer = { data?: unknown; error?: unknown } | Error;
type Query = { table: string; op: string; values?: unknown; filters: unknown[][] };

/** A client that answers "<op> <table>" with the given answer and notes every query with its filters. */
function database(answers: Record<string, Answer> = {}) {
  const queries: Query[] = [];
  const from = (table: string) => {
    const query: Query = { table, op: "", filters: [] };
    const chain: Record<string, unknown> = {
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => {
        const answer = answers[`${query.op} ${table}`] ?? {};
        return answer instanceof Error ? reject(answer) : resolve({ data: null, error: null, ...answer });
      },
    };
    for (const op of ["select", "insert", "update", "delete"]) {
      chain[op] = (values?: unknown) => {
        // `.insert(…).select("id")` stays an insert.
        if (!query.op) Object.assign(query, { op, values });
        return chain;
      };
    }
    for (const filter of ["eq", "in"]) {
      chain[filter] = (...args: unknown[]) => {
        query.filters.push(args);
        return chain;
      };
    }
    chain.single = chain.maybeSingle = () => chain;
    queries.push(query);
    return chain;
  };
  return { client: { from } as never, queries, ops: () => queries.map((q) => `${q.op} ${q.table}`) };
}

const question = { messages: [{ role: "user", content: "Write a poem" }] };
const open = (db: ReturnType<typeof database>, input: object = {}, uploads: unknown[] = []) =>
  openTurn(db.client, "u1", { ...question, ...input } as never, null, uploads as never);
const created = { "insert conversations": { data: { id: "c1" } }, "insert messages": { data: { id: "m1" } } };
const down = new Error("database down");

beforeEach(() => {
  vi.resetAllMocks();
  store.collectAttachmentPaths.mockResolvedValue(["p1"]);
});

describe("openTurn", () => {
  it.each([
    ["no message", []],
    ["a reply at the end", [{ role: "assistant", content: "Hello" }]],
  ])("refuses %s before anything is written", async (_name, messages) => {
    const db = database(created);
    await expect(open(db, { messages })).rejects.toThrow("last message must be role 'user'");
    expect(db.queries).toEqual([]);
  });

  it.each<[string, Record<string, Answer>, string]>([
    ["the conversation cannot be created", { "insert conversations": { error: down } }, "database down"],
    ["the conversation comes back without an id", { "insert conversations": {} }, "conversation insert returned no id"],
    ["the question cannot be written", { "insert messages": { error: down } }, "database down"],
    ["the question comes back without an id", { "insert messages": {} }, "message insert returned no id"],
  ])("throws when %s", async (_name, answers, message) => {
    await expect(open(database({ ...created, ...answers }))).rejects.toThrow(message);
  });

  it("does not start a second chat when the existing one cannot be read", async () => {
    const db = database({ ...created, "select conversations": { error: down } });
    await expect(open(db, { conversationId: "old" })).rejects.toThrow();
    expect(db.ops()).toEqual(["select conversations"]);
  });

  it("starts a new chat when the given one is gone or someone else's", async () => {
    const db = database(created);
    expect(await open(db, { conversationId: "foreign" })).toMatchObject({ conversationId: "c1", createdConversation: true });
    expect(db.queries[0].filters).toEqual([["id", "foreign"], ["user_id", "u1"]]);
  });

  it.each<[string, Answer, string | null]>([
    ["an own prompt", { data: { id: "p1" } }, "p1"],
    ["a foreign prompt", { data: null }, null],
  ])("notes the origin only for an own prompt: %s", async (_name, answer, origin) => {
    const db = database({ ...created, "select saved_prompts": answer });
    await open(db, { fromPromptId: "p1" });
    expect(db.queries.find((q) => q.op === "insert")?.values).toMatchObject({ source_prompt_id: origin });
  });

  it.each([
    ["a new chat goes with it", {}, {}, ["delete conversations"]],
    ["in an existing chat only the question goes", { conversationId: "c1" }, { "select conversations": { data: { id: "c1" } } }, ["delete messages"]],
  ])("takes the question back when its files cannot be stored: %s", async (_name, input, answers, deletes) => {
    store.storeAttachments.mockRejectedValue(new Error("bucket full"));
    const db = database({ ...created, ...answers });
    await expect(open(db, input, [{ name: "a.png" }])).rejects.toThrow("bucket full");
    expect(db.ops().filter((op) => op.startsWith("delete"))).toEqual(deletes);
  });
});

describe("completeTurn", () => {
  it.each<[string, Answer, string]>([
    ["the reply cannot be written", { error: down }, "database down"],
    ["the reply comes back without an id", {}, "message insert returned no id"],
  ])("throws when %s", async (_name, answer, message) => {
    await expect(completeTurn(database({ "insert messages": answer }).client, "u1", "c1", "Hi")).rejects.toThrow(message);
  });

  it.each([MAX_ASSISTANT_MESSAGE_CHARS, MAX_ASSISTANT_MESSAGE_CHARS + 1])(
    "stores a reply of %i characters so that the next request still accepts it",
    async (length) => {
      const db = database(created);
      expect(await completeTurn(db.client, "u1", "c1", "x".repeat(length))).toBe("m1");
      const { content } = db.queries[0].values as { content: string };
      expect(content.length).toBeLessThanOrEqual(MAX_ASSISTANT_MESSAGE_CHARS);
      if (length === MAX_ASSISTANT_MESSAGE_CHARS) expect(content).toHaveLength(length);
    }
  );
});

describe("cleaning up after a turn", () => {
  const opened = { conversationId: "c1", userMessageId: "m1", createdConversation: false, attachments: [{ storagePath: "p1" }] };
  const rollback = (db: ReturnType<typeof database>, over: object = {}) =>
    rollbackTurn(db.client, "u1", { ...opened, ...over } as never);

  it("deletes a replaced reply only in the own chat and only as a reply", async () => {
    const db = database();
    await dropReplacedReply(db.client, "u1", "c1", "m0");
    expect(db.queries[0].filters).toEqual([["id", "m0"], ["conversation_id", "c1"], ["user_id", "u1"], ["role", "assistant"]]);
  });

  it("asks nothing when no message was superseded", async () => {
    const db = database();
    await dropSupersededMessages(db.client, "u1", "c1", []);
    expect(db.queries).toEqual([]);
  });

  it("deletes superseded messages even when their file paths cannot be read, and reports it", async () => {
    store.collectAttachmentPaths.mockRejectedValue(down);
    const db = database();
    await dropSupersededMessages(db.client, "u1", "c1", ["m1"]);
    expect(db.ops()).toEqual(["delete messages"]);
    expect(store.removeStoredObjects).toHaveBeenCalledExactlyOnceWith([]);
    expect(captureError).toHaveBeenCalledExactlyOnceWith("chat.attachment_paths_failed", down, {
      userId: "u1",
      conversationId: "c1",
    });
  });

  // Decision table: the files go exactly when the rows are gone, otherwise a message would point to a missing file.
  it.each<[string, Answer, boolean]>([
    ["the rows are gone", {}, true],
    ["the database refuses", { error: down }, false],
    ["the connection breaks", down, false],
  ])("removes the files only with the rows: %s", async (_name, answer, removed) => {
    const db = database({ "delete messages": answer });
    await dropSupersededMessages(db.client, "u1", "c1", ["m1"]);
    await rollback(db);
    expect(store.removeStoredObjects.mock.calls).toEqual(removed ? [[["p1"]], [["p1"]]] : []);
  });

  it("rolls nothing back when no question was written", async () => {
    const db = database();
    await rollback(db, { userMessageId: null });
    expect(db.queries).toEqual([]);
    expect(store.removeStoredObjects).not.toHaveBeenCalled();
  });

  it("does not turn a failed clean-up of the replaced reply into a failed turn", async () => {
    await expect(dropReplacedReply(database({ "delete messages": down }).client, "u1", "c1", "m0")).resolves.toBeUndefined();
  });
});
