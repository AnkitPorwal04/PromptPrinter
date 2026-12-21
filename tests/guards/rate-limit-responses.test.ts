import { readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { parse, walk } from "./parse-source";

// Chat, browser and terminal app read `kind`, `retryAfter` and the header: a written-out 429 next to it would soon deviate. Two
// rejections are no rate limit and have no wait until a time window.
const OTHER_429 = [
  // The terminal app asks faster than `interval` (RFC 8628, "slow_down").
  "src/app/api/cli/token/route.ts",
  // The sign-in throttle per address deliberately doesn't say how long (server/security/sign-in-throttle.ts).
  "src/app/api/auth/route.ts",
];

describe("429 in den Routen", () => {
  const root = process.cwd();
  const sources = (dir: string): string[] =>
    readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return sources(path);
      return /\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [path] : [];
    });

  /** Every place `problem(429, …)` outside the helper, per call the file path. */
  function written429(file: string, text?: string): string[] {
    const found: string[] = [];
    walk(parse(file, text), (node) => {
      if (!ts.isCallExpression(node) || node.expression.getText() !== "problem") return;
      if (node.arguments[0]?.getText() === "429") found.push(file);
    });
    return found;
  }

  it("kommt nur aus rateLimitedProblem, ausser an den zwei benannten Stellen, je einmal", () => {
    const files = [...sources("src/app/api"), "src/server/model-call.ts"];
    expect(files.length).toBeGreaterThan(20);
    const found = files.flatMap((file) => written429(file));
    expect(found.sort()).toEqual([...OTHER_429].sort());
  });

  it("erkennt eine ausgeschriebene Absage", () => {
    expect(written429("route.ts", "return problem(\n  429,\n  m.x\n);")).toHaveLength(1);
    expect(written429("route.ts", "return rateLimitedProblem(m.x, rl);")).toHaveLength(0);
  });
});
