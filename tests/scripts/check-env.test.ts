import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseEnv } from "../../scripts/check-env.mjs";

// scripts/check-env.mjs runs before every Docker start (npm run docker:dev and docker:prod). It reads .env and
// .env.local itself, so its parsing has to match Docker Compose's: a note after a value must not become part of it.

describe("parseEnv", () => {
  it("skips blank lines, whole-line comments and lines without =", () => {
    expect(parseEnv("# a comment\n\n   # indented comment\nNOT_A_VARIABLE\nA=1\n")).toEqual({ A: "1" });
  });

  it("drops a comment after an unquoted value", () => {
    expect(parseEnv("SELF_HOSTED=1 # my laptop")).toEqual({ SELF_HOSTED: "1" });
    expect(parseEnv("URL=http://localhost:3000\t# tab before the note")).toEqual({ URL: "http://localhost:3000" });
  });

  it("keeps a # that has no space before it in an unquoted value", () => {
    expect(parseEnv("TOKEN=abc#def")).toEqual({ TOKEN: "abc#def" });
  });

  it("keeps a # inside quotes and removes the quotes", () => {
    expect(parseEnv('SECRET="abc # not a comment"')).toEqual({ SECRET: "abc # not a comment" });
    expect(parseEnv("SECRET='a#b'")).toEqual({ SECRET: "a#b" });
  });

  it("drops a comment after a quoted value without leaving a quote behind", () => {
    expect(parseEnv('KEY="abc" # note')).toEqual({ KEY: "abc" });
    expect(parseEnv("KEY='abc'   # note")).toEqual({ KEY: "abc" });
  });

  it("reads an empty value as empty, with or without a comment or quotes", () => {
    expect(parseEnv('A=\nB= # note\nC=""\nD="" # note')).toEqual({ A: "", B: "", C: "", D: "" });
  });

  it("handles Windows line endings and spaces around the key", () => {
    expect(parseEnv("A = 1 # note\r\nB=two\r\n")).toEqual({ A: "1", B: "two" });
  });
});

// The script finds the .env files next to its own folder, so each run works on a copy in a temporary folder.
const PROD_COMPLETE = [
  "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY=anon",
  "SUPABASE_SERVICE_ROLE_KEY=service",
  "NEXT_PUBLIC_APP_URL=http://localhost:3000",
  "API_KEY_ENCRYPTION_SECRET=secret",
].join("\n");

let root: string | undefined;

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

function runCheck(mode: string, files: Record<string, string>) {
  root = mkdtempSync(join(tmpdir(), "pp-check-env-"));
  mkdirSync(join(root, "scripts"));
  copyFileSync("scripts/check-env.mjs", join(root, "scripts/check-env.mjs"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
  return spawnSync(process.execPath, [join(root, "scripts/check-env.mjs"), mode], { encoding: "utf8" });
}

describe("scripts/check-env.mjs", () => {
  it("counts SELF_HOSTED=1 with a comment after it as self-hosted, so Upstash is optional", () => {
    for (const line of ["SELF_HOSTED=1", "SELF_HOSTED=1 # my laptop", 'SELF_HOSTED="1" # my laptop']) {
      const child = runCheck("prod", { ".env": `${PROD_COMPLETE}\n${line}\n`, ".env.local": PROD_COMPLETE });
      expect(child.status, `${line}\n${child.stderr}`).toBe(0);
      rmSync(root!, { recursive: true, force: true });
    }
  });

  it("asks for Upstash in production without SELF_HOSTED=1", () => {
    const child = runCheck("prod", {
      ".env": `${PROD_COMPLETE}\nSELF_HOSTED=0 # 1 would be self-hosted\n`,
      ".env.local": PROD_COMPLETE,
    });
    expect(child.status).toBe(1);
    expect(child.stderr).toContain("UPSTASH_REDIS_REST_URL");
  });

  it("reports a missing file", () => {
    const child = runCheck("dev", {});
    expect(child.status).toBe(1);
    expect(child.stderr).toContain(".env.local");
  });

  it("passes dev with every required variable, comments included", () => {
    const child = runCheck("dev", { ".env.local": `# local stack\n${PROD_COMPLETE.replaceAll("\n", " # note\n")}\n` });
    expect(child.status, child.stderr).toBe(0);
  });

  it("rejects an unknown mode", () => {
    expect(runCheck("staging", {}).status).toBe(2);
  });
});
