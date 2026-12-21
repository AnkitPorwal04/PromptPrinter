import "server-only";

import { problem } from "@/server/http/api-problem";
import { flattenIssues, responseIssues, type z } from "@/shared/lib/zod";
import type { Messages } from "@/shared/i18n/messages/de";
import { fmt } from "@/shared/i18n/format";

// How a rejected input reaches the user (#130). The routes used to send `detail: "Invalid request"`, in English and without
// saying which field it was, and the UI only shows `detail`. Now there is a sentence in the caller's language that names the
// field. `issues` stays as it was: the machine-readable part of the response, which the `*.validation.cases.json` next to
// the routes pin down.

type ApiMessages = Messages["api"];

/** The body is not readable JSON. */
export function invalidJsonProblem(m: Pick<ApiMessages, "unreadable">) {
  return problem(400, m.unreadable);
}

/**
 * A sentence for the first error. Names the field only if the dictionary knows it (`api.fields`) and the error can be said
 * in plain words (empty, too short, too long, no address, no email address). Everything else, such as an unknown key, stays
 * with the general sentence: no user does that by hand.
 */
export function describeIssue(issue: z.core.$ZodIssue, m: ApiMessages): string {
  const key = String(issue.path[0] ?? "");
  const labels: Record<string, string> = m.fields;
  const field = Object.hasOwn(labels, key) ? labels[key] : undefined;
  if (!field) return m.unprocessable;

  switch (issue.code) {
    // A missing field is an empty one to the user.
    case "invalid_type":
      return fmt(m.fieldEmpty, { field });
    case "too_small":
      if (issue.origin !== "string") break;
      return Number(issue.minimum) <= 1
        ? fmt(m.fieldEmpty, { field })
        : fmt(m.fieldTooShort, { field, min: String(issue.minimum) });
    case "too_big":
      if (issue.origin !== "string") break;
      return fmt(m.fieldTooLong, { field, max: String(issue.maximum) });
    case "invalid_format":
      if (issue.format === "url") return fmt(m.fieldUrl, { field });
      if (issue.format === "email") return m.invalidEmail;
      break;
  }
  return m.unprocessable;
}

/**
 * 400 for an input the schema rejects. `describe` names WHAT the user is told when that is not the same errors as the
 * response's: for a union, `issues` reports the first soft branch (see `responseIssues`), but the user means the branch they
 * filled in.
 */
export function validationProblem(
  m: ApiMessages,
  issues: readonly z.core.$ZodIssue[],
  describe: readonly z.core.$ZodIssue[] = issues
) {
  const first = flattenIssues(describe)[0];
  return problem(400, first ? describeIssue(first, m) : m.unprocessable, {
    issues: responseIssues(issues),
  });
}
