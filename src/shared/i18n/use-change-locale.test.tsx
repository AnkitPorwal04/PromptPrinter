// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
const getUser = vi.fn();
const read = vi.fn();
const write = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/shared/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser },
    from: () => ({
      select: () => ({ eq: (_column: string, id: string) => ({ maybeSingle: () => read(id) }) }),
      update: (values: unknown) => ({ eq: async (_column: string, id: string) => write(values, id) }),
    }),
  }),
}));

import { useChangeLocale } from "./use-change-locale";
import { LOCALE_COOKIE } from "./locales";

async function change() {
  const { result } = renderHook(() => useChangeLocale());
  await act(async () => void (await result.current.change("fr")));
}

beforeEach(() => {
  vi.clearAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
  write.mockReturnValue({ error: null });
});
afterEach(() => {
  document.cookie = `${LOCALE_COOKIE}=; path=/; max-age=0`;
});

describe("useChangeLocale", () => {
  it("keeps the other settings of the account", async () => {
    read.mockResolvedValue({ data: { settings: { interested_in: ["cli"], locale: "de" } }, error: null });
    await change();
    expect(write).toHaveBeenCalledExactlyOnceWith({ settings: { interested_in: ["cli"], locale: "fr" } }, "u1");
  });

  it.each([null, "text", ["a"], 5])("starts afresh from settings that are no object: %j", async (settings) => {
    read.mockResolvedValue({ data: { settings }, error: null });
    await change();
    expect(write).toHaveBeenCalledExactlyOnceWith({ settings: { locale: "fr" } }, "u1");
  });

  // Decision table: whatever goes wrong with the profile, the language of this device switches and nothing gets overwritten.
  it.each<[string, () => void]>([
    ["the settings cannot be read", () => read.mockResolvedValue({ data: null, error: { message: "timeout" } })],
    ["there is no profile row", () => read.mockResolvedValue({ data: null, error: null })],
    ["nobody is signed in", () => getUser.mockResolvedValue({ data: { user: null } })],
    ["the network is gone", () => getUser.mockRejectedValue(new TypeError("Failed to fetch"))],
  ])("switches the language without writing when %s", async (_name, arrange) => {
    arrange();
    await change();
    expect(write).not.toHaveBeenCalled();
    expect(document.cookie).toContain(`${LOCALE_COOKIE}=fr`);
    expect(refresh).toHaveBeenCalledOnce();
  });
});
