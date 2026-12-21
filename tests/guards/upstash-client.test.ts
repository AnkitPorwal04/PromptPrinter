import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { moduleReferences, parse } from "./parse-source";

// The Upstash client is built only by server/security/redis-client.ts. A second build decides for itself from when there is Redis
// and how answers are read, and bypasses the dummies that replace the shared one. Whoever fetches the package as a value builds or
// can build; `import type` stays free. Read with the parser (parse-source.ts): every spelling of an import counts, a comment doesn't.
const ROOT = process.cwd();
const CLIENT = "src/server/security/redis-client.ts";

/** The lines where the file fetches something from "@upstash/redis" as a value. */
function upstashValueImports(file: string, text?: string): number[] {
  return moduleReferences(parse(file, text))
    .filter((ref) => !ref.typeOnly && ref.values.length > 0 && /^@upstash\/redis(?:\/|$)/.test(ref.specifier ?? ""))
    .map((ref) => ref.line);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(?:ts|tsx|mts|js|jsx|mjs)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const files = sourceFiles(join(ROOT, "src")).map((file) => relative(ROOT, file).replace(/\\/g, "/"));

describe("ein Upstash-Client", () => {
  it("nur redis-client.ts holt den Client aus dem Paket", () => {
    expect(files.length).toBeGreaterThan(300);
    expect(upstashValueImports(CLIENT)).not.toEqual([]);

    const offenders = files.filter((file) => file !== CLIENT && upstashValueImports(file).length > 0);

    expect(
      offenders,
      `Diese Dateien bauen ihren eigenen Upstash-Client. Nimm redis oder rawRedis aus ${CLIENT}:\n  ` +
        offenders.join("\n  ")
    ).toEqual([]);
  });

  it("sieht jede Schreibweise, die den Wert holt", () => {
    for (const text of [
      `import { Redis } from "@upstash/redis";`,
      `import { Redis as Client } from "@upstash/redis";`,
      `import * as upstash from "@upstash/redis";`,
      `export { Redis } from "@upstash/redis";`,
      `const { Redis } = await import("@upstash/redis");`,
      `const { Redis } = require("@upstash/redis");`,
      `import { Redis } from "@upstash/redis/cloudflare";`,
    ]) {
      expect(upstashValueImports("src/server/a.ts", text), text).toHaveLength(1);
    }
  });

  it("lässt Typen, Kommentare und andere Pakete durch", () => {
    for (const text of [
      `import type { Redis } from "@upstash/redis";`,
      `import { type Redis } from "@upstash/redis";`,
      `type Client = import("@upstash/redis").Redis;`,
      `// import { Redis } from "@upstash/redis";`,
      `import { Ratelimit } from "@upstash/ratelimit";`,
    ]) {
      expect(upstashValueImports("src/server/a.ts", text), text).toEqual([]);
    }
  });
});
