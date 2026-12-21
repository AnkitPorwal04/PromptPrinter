import { describe, expect, it } from "vitest";
import * as z from "./zod";

// #134: on the first object schema zod checks with `Function("")` whether `eval` is allowed. The CSP forbids it, and the browser
// reported the (caught) probe as a violation on every page with a form. In the browser the wrapper therefore sets `jitless`, and
// the probe is dropped. This file runs in jsdom (`window` exists), so in the browser's state; `zod.test.ts` next to it runs in Node.

describe("zod im Browser: keine eval-Probe", () => {
  it("läuft in einer Umgebung mit window", () => {
    expect(typeof window).toBe("object");
  });

  it("ruft Function() nicht auf, auch nicht beim Prüfen eines Objekts", () => {
    const original = globalThis.Function;
    const calls: unknown[][] = [];
    globalThis.Function = new Proxy(original, {
      apply(target, thisArg, args) {
        calls.push(args);
        return Reflect.apply(target, thisArg, args);
      },
      construct(target, args, newTarget) {
        calls.push(args);
        return Reflect.construct(target, args, newTarget);
      },
    });
    try {
      const schema = z.object({ email: z.string().email(), password: z.string().min(1) });
      expect(schema.safeParse({ email: "a@b.test", password: "x" }).success).toBe(true);
      expect(schema.safeParse({ email: "kaputt", password: "" }).success).toBe(false);
    } finally {
      globalThis.Function = original;
    }
    expect(calls).toEqual([]);
  });
});
