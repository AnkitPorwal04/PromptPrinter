import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Tables } from "@/shared/supabase/database.types";

// A stand-in for the table: rows in memory, filters like PostgREST, and user_code unique as in the database. So what counts
// is which rows are really hit, not which methods were called.
type Row = Tables<"cli_device_requests">;
let rows: Partial<Row>[] = [];
let failWith: string | null = null;
let failDelete = false;
let nextId = 0;

const DEFAULTS = { status: "pending", user_id: null, last_polled_at: null };

function table() {
  const filters: ((row: Partial<Row>) => boolean)[] = [];
  let op: { kind: "select" | "update" | "delete"; values?: Partial<Row> } = { kind: "select" };
  const run = () => {
    if (failWith || (failDelete && op.kind === "delete")) return { data: null, error: { message: failWith ?? "delete failed" } };
    const hits = rows.filter((row) => filters.every((f) => f(row)));
    if (op.kind === "update") hits.forEach((row) => Object.assign(row, op.values));
    if (op.kind === "delete") rows = rows.filter((row) => !hits.includes(row));
    return { data: hits.map((row) => ({ ...row })), error: null };
  };
  const chain = {
    insert: async (values: Partial<Row>) => {
      if (failWith) return { error: { message: failWith, code: "XX000" } };
      if (rows.some((row) => row.user_code === values.user_code)) {
        return { error: { message: "duplicate key", code: "23505" } };
      }
      rows.push({ ...DEFAULTS, id: `id-${++nextId}`, created_at: new Date().toISOString(), ...values });
      return { error: null };
    },
    update: (values: Partial<Row>) => ((op = { kind: "update", values }), chain),
    delete: () => ((op = { kind: "delete" }), chain),
    select: () => chain,
    eq: (column: keyof Row, value: unknown) => (filters.push((row) => row[column] === value), chain),
    gt: (column: keyof Row, value: string) => (filters.push((row) => String(row[column]) > value), chain),
    lt: (column: keyof Row, value: string) => (filters.push((row) => String(row[column]) < value), chain),
    maybeSingle: async () => {
      const { data, error } = run();
      return { data: data?.[0] ?? null, error };
    },
    then: (resolve: (v: unknown) => unknown) => resolve(run()),
  };
  return chain;
}

vi.mock("@/server/supabase/admin", () => ({ createAdminClient: () => ({ from: () => table() }) }));

const userCodes: string[] = [];
vi.mock("@/server/cli-login/codes", async (original) => {
  const real = await original<typeof import("@/server/cli-login/codes")>();
  return { ...real, newUserCode: () => userCodes.shift() ?? real.newUserCode() };
});

import { DEVICE_REQUEST_TTL_MS } from "@/server/cli-login/codes";
import {
  claimApprovedRequest,
  createDeviceRequest,
  decideRequest,
  findPendingRequest,
  findRequestByDeviceCode,
  markPolled,
} from "@/server/cli-login/store";

const USER = "11111111-1111-4111-8111-111111111111";
const CONTEXT = { ip: "203.0.113.7", location: "Basel, CH", userAgent: "promptprinter/0.2" };
const START = new Date("2026-12-22T10:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

const create = () => createDeviceRequest("Laptop", CONTEXT);
const after = (ms: number) => vi.setSystemTime(START.getTime() + ms);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  rows = [];
  userCodes.length = 0;
  failWith = null;
  failDelete = false;
});
afterEach(() => vi.useRealTimers());

describe("createDeviceRequest", () => {
  it("hands out both codes and stores the device code only as a hash", async () => {
    const { deviceCode, userCode, expiresAt } = await create();
    expect(expiresAt).toBe(new Date(START.getTime() + DEVICE_REQUEST_TTL_MS).toISOString());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ user_code: userCode, status: "pending", user_id: null, client_name: "Laptop" });
    expect(JSON.stringify(rows)).not.toContain(deviceCode);
  });

  it("tries again when a user code is taken, up to three times", async () => {
    userCodes.push("SAME", "SAME", "SAME", "FREE");
    await create();
    expect((await create()).userCode).toBe("FREE");
    expect(rows).toHaveLength(2);
  });

  it("gives up after the third taken code", async () => {
    userCodes.push("SAME", "SAME", "SAME", "SAME", "FREE");
    await create();
    await expect(create()).rejects.toThrow("mehrfach vergeben");
    expect(userCodes).toEqual(["FREE"]);
  });

  it("does not repeat any other error", async () => {
    failWith = "db down";
    userCodes.push("ONE", "TWO");
    await expect(create()).rejects.toThrow("cli_device_requests insert: db down");
    expect(userCodes).toEqual(["TWO"]);
  });

  it.each([
    ["a day after expiry, to the millisecond: stays", DAY_MS, 2],
    ["a day and a millisecond after expiry: goes", DAY_MS + 1, 1],
  ])("clears old rows: %s", async (_name, sinceExpiry, left) => {
    await create();
    after(DEVICE_REQUEST_TTL_MS + sinceExpiry);
    await create();
    expect(rows).toHaveLength(left);
  });

  it("signs in even when the cleanup fails", async () => {
    failDelete = true;
    await expect(create()).resolves.toMatchObject({ userCode: expect.any(String) });
  });
});

// State table: a request goes pending -> approved -> consumed or pending -> denied, and nothing else.
describe("states of a request", () => {
  type State = "pending" | "approved" | "denied" | "consumed";
  async function requestIn(state: State) {
    const codes = await create();
    Object.assign(rows[0], { status: state, user_id: state === "pending" ? null : USER });
    return { ...codes, id: rows[0].id! };
  }

  it.each<[State, { found: boolean; decided: boolean; claimed: boolean }]>([
    ["pending", { found: true, decided: true, claimed: false }],
    ["approved", { found: false, decided: false, claimed: true }],
    ["denied", { found: false, decided: false, claimed: false }],
    ["consumed", { found: false, decided: false, claimed: false }],
  ])("%s", async (state, expected) => {
    const first = await requestIn(state);
    expect((await findPendingRequest(first.userCode)) !== null).toBe(expected.found);
    expect((await claimApprovedRequest(first.id)) !== null).toBe(expected.claimed);
    rows = [];
    const second = await requestIn(state);
    expect(await decideRequest(second.userCode, USER, "approved")).toBe(expected.decided);
  });

  it("after expiry nothing moves any more, one millisecond before it still does", async () => {
    const pending = await requestIn("pending");
    after(DEVICE_REQUEST_TTL_MS);
    expect(await findPendingRequest(pending.userCode)).toBeNull();
    expect(await decideRequest(pending.userCode, USER, "approved")).toBe(false);
    rows[0].status = "approved";
    expect(await claimApprovedRequest(pending.id)).toBeNull();

    after(DEVICE_REQUEST_TTL_MS - 1);
    rows[0].user_id = USER;
    expect(await claimApprovedRequest(pending.id)).toEqual({ userId: USER, clientName: "Laptop" });
  });

  it("the first decision stands", async () => {
    const { userCode } = await create();
    expect(await decideRequest(userCode, USER, "denied")).toBe(true);
    expect(await decideRequest(userCode, "someone-else", "approved")).toBe(false);
    expect(rows[0]).toMatchObject({ status: "denied", user_id: USER });
  });

  it("an approved request is handed out once", async () => {
    const { userCode } = await create();
    await decideRequest(userCode, USER, "approved");
    const id = rows[0].id!;
    expect(await claimApprovedRequest(id)).toEqual({ userId: USER, clientName: "Laptop" });
    expect(await claimApprovedRequest(id)).toBeNull();
  });

  it("a claim without an account hands out nothing", async () => {
    const { id } = await requestIn("approved");
    rows[0].user_id = null;
    expect(await claimApprovedRequest(id)).toBeNull();
  });

  it("only touches the request that was named", async () => {
    const mine = await create();
    const other = await create();
    await decideRequest(mine.userCode, USER, "approved");
    expect(rows.find((row) => row.user_code === other.userCode)?.status).toBe("pending");
    expect(await claimApprovedRequest(rows.find((row) => row.user_code === other.userCode)!.id!)).toBeNull();
  });
});

describe("reading and polling", () => {
  it("shows the approval page where the request comes from", async () => {
    const { userCode } = await create();
    expect(await findPendingRequest(userCode)).toEqual({ clientName: "Laptop", createdAt: START.toISOString(), ...CONTEXT });
    expect(await findPendingRequest("UNKNOWN")).toBeNull();
  });

  it("finds a request by its device code and by nothing else", async () => {
    const { deviceCode, userCode } = await create();
    expect((await findRequestByDeviceCode(deviceCode))?.id).toBe(rows[0].id);
    expect(await findRequestByDeviceCode(userCode)).toBeNull();
    expect(await findRequestByDeviceCode(rows[0].device_code_hash!)).toBeNull();
  });

  it("remembers the last poll of this request only", async () => {
    await create();
    await create();
    after(5000);
    await markPolled(rows[0].id!);
    expect(rows[0].last_polled_at).toBe(new Date(START.getTime() + 5000).toISOString());
    expect(rows[1].last_polled_at).toBeNull();
  });
});

describe("database errors", () => {
  it.each<[string, () => Promise<unknown>]>([
    ["findPendingRequest", () => findPendingRequest("CODE")],
    ["decideRequest", () => decideRequest("CODE", USER, "approved")],
    ["findRequestByDeviceCode", () => findRequestByDeviceCode("code")],
    ["claimApprovedRequest", () => claimApprovedRequest("id")],
  ])("%s throws, an outage is no answer", async (_name, call) => {
    failWith = "db down";
    await expect(call()).rejects.toThrow(/^cli_device_requests \w+: db down$/);
  });

  it("markPolled is best effort", async () => {
    failWith = "db down";
    await expect(markPolled("id")).resolves.toBeUndefined();
  });
});
