import { afterEach, describe, expect, it, vi } from "vitest";
import { createAdminClient } from "@/server/supabase/admin";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function env(url: string, key: string) {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", key);
}

describe("createAdminClient", () => {
  it.each([
    ["no address", "", "key"],
    ["no key", "https://placeholder.supabase.co", ""],
    ["neither", "", ""],
  ])("refuses with %s instead of building a client that cannot work", (_name, url, key) => {
    env(url, key);
    expect(() => createAdminClient()).toThrow("Missing Supabase admin credentials.");
  });

  it("refuses in the browser even with credentials", () => {
    env("https://placeholder.supabase.co", "key");
    vi.stubGlobal("window", {});
    expect(() => createAdminClient()).toThrow("must never run in the browser");
  });

  it("builds a client when both are set", () => {
    env("https://placeholder.supabase.co", "key");
    expect(createAdminClient().from).toBeTypeOf("function");
  });
});
