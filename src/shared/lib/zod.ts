import { config, type z } from "zod";

// zod 4 with the messages of zod 3.
//
// Why: the routes pass `issues: [{ path, message }]` on in the 400 answer, and the protocol names the same texts. zod 4 changed
// the wording of all default messages ("Required" became "Invalid input: expected string, received undefined", "String must
// contain at least 1 character(s)" became "Too small: expected string to have >=1 characters" and so on). The answers are a
// contract that the tests next to the routes pin (`*.validation.test.ts`); the major version change should not alter them.
// Whoever likes the new texts deletes this module, replaces the imports of "@/shared/lib/zod" with "zod" and records the cases
// anew (`RECORD_VALIDATION=1`).
//
// Only a message text: decisions (valid, invalid), field paths and status codes stay those of zod. What finds nothing fitting here
// gets zod 4's default.
//
// Important: every file in the source imports `z` from here, never from "zod" (tests/guards/zod-import.test.ts). Otherwise a
// schema would run before the `config()` below and get the new wording.
//
// Two things for the browser (#134), both measured on the /login bundle (393 KB raw, 89 KB gzip):
//
// 1. The output is `export * from "zod"`, not `export { z }`. As a namespace value (`z`) zod pulls every one of its exports into
//    the bundle, also the roughly 60 locale packs: Webpack can't trace the accesses `z.object(...)` through a wrapper back to the
//    single exports. Whoever ends up in the browser (components and the modules they load) therefore writes
//    `import * as z from "@/shared/lib/zod"`: the same `z.object(...)` in the source, but a real namespace of the wrapper whose
//    accesses Webpack resolves down to the single export (89 KB gzip down to 24 KB). On the server the size doesn't matter,
//    `import { z }` stays allowed there (tests/guards/zod-import.test.ts pins the list).
//
// 2. `jitless` in the browser. On the first object schema zod checks with `Function("")` whether `eval` is allowed. Our CSP
//    rightly forbids `eval`, the browser reports the probe as a violation on every page with a form. Under `jitless` the probe is
//    dropped; the decisions stay the same, only the way is the slower one (not measurable with an email and a password). On the
//    server the fast way stays.

type RawIssue = z.core.$ZodRawIssue;

/** Der Typ eines Werts, wie zod 3 ihn in "Expected X, received Y" nannte. */
function receivedType(value: unknown): string {
  switch (typeof value) {
    case "undefined":
      return "undefined";
    case "string":
      return "string";
    case "number":
      return Number.isNaN(value) ? "nan" : "number";
    case "boolean":
      return "boolean";
    case "function":
      return "function";
    case "bigint":
      return "bigint";
    case "symbol":
      return "symbol";
    case "object":
      if (Array.isArray(value)) return "array";
      if (value === null) return "null";
      if (value instanceof Map) return "map";
      if (value instanceof Set) return "set";
      if (value instanceof Date) return "date";
      return "object";
    default:
      return "unknown";
  }
}

// zod 3 aborted a branch's check on these errors; others (too long, wrong format, unknown keys) let it carry on. That decided
// which branch of a union was reported (see responseIssues below).
const ABORTING_CODES = new Set(["invalid_type", "invalid_value", "invalid_union"]);

function zod3Message(issue: RawIssue): string | undefined {
  try {
    switch (issue.code) {
      case "invalid_type": {
        const received = receivedType(issue.input);
        return received === "undefined" ? "Required" : `Expected ${issue.expected}, received ${received}`;
      }
      case "too_small": {
        const min = String(issue.minimum);
        const bound = issue.exact ? "exactly" : issue.inclusive ? "at least" : null;
        if (issue.origin === "string") return `String must contain ${bound ?? "over"} ${min} character(s)`;
        if (issue.origin === "array") return `Array must contain ${bound ?? "more than"} ${min} element(s)`;
        if (issue.origin === "number") {
          const phrase = issue.exact ? "exactly equal to " : issue.inclusive ? "greater than or equal to " : "greater than ";
          return `Number must be ${phrase}${min}`;
        }
        return undefined;
      }
      case "too_big": {
        const max = String(issue.maximum);
        const bound = issue.exact ? "exactly" : issue.inclusive ? "at most" : null;
        if (issue.origin === "string") return `String must contain ${bound ?? "under"} ${max} character(s)`;
        if (issue.origin === "array") return `Array must contain ${bound ?? "less than"} ${max} element(s)`;
        if (issue.origin === "number") {
          const phrase = issue.exact ? "exactly equal to " : issue.inclusive ? "less than or equal to " : "less than ";
          return `Number must be ${phrase}${max}`;
        }
        return undefined;
      }
      case "invalid_format":
        switch (issue.format) {
          case "email":
            return "Invalid email";
          case "url":
            return "Invalid url";
          case "guid":
          case "uuid":
            return "Invalid uuid";
          case "regex":
            return "Invalid";
          default:
            return undefined;
        }
      case "unrecognized_keys":
        return `Unrecognized key(s) in object: ${issue.keys.map((key) => `'${key}'`).join(", ")}`;
      default:
        return undefined;
    }
  } catch {
    // The message is only a label: an error here must never abort a request.
    return undefined;
  }
}

/** An error as the routes give it out in the 400 answer. */
export type ResponseIssue = { path: PropertyKey[]; message: string };

/**
 * The errors for the 400 answer, fanned out as under zod 3.
 *
 * For a union (`z.union`) zod 3 reported the errors of the FIRST branch that had only "soft" errors (too long, too short, unknown
 * keys), each with its own path; if there was no such branch, a general "Invalid input". zod 4 always delivers a single
 * `invalid_union` error with the branches inside. Here the first such branch is fanned out again (paths relative to the union,
 * so with its path in front); everything else stays as zod reports it.
 */
export function responseIssues(issues: readonly z.core.$ZodIssue[]): ResponseIssue[] {
  return flattenIssues(issues).map((issue) => ({ path: [...issue.path], message: issue.message }));
}

/**
 * The same fan-out as in `responseIssues`, but with the whole errors (code, limits, format) instead of only path and text. Whoever
 * wants to tell the user a sentence in their language needs the code and not the English text.
 */
export function flattenIssues(issues: readonly z.core.$ZodIssue[]): z.core.$ZodIssue[] {
  return issues.flatMap((issue): z.core.$ZodIssue[] => {
    if (issue.code === "invalid_union") {
      for (const option of issue.errors) {
        if (option.length > 0 && option.every((item) => !ABORTING_CODES.has(item.code))) {
          return flattenIssues(option.map((item) => ({ ...item, path: [...issue.path, ...item.path] })));
        }
      }
    }
    return [issue];
  });
}

config({ customError: zod3Message, jitless: typeof window !== "undefined" });

export * from "zod";
