import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LABEL, MAX_LOG_CHARS, TITLE, bodyFor, excerpt, plan, run } from "../../scripts/audit-issue.mjs";

// The daily audit (.github/workflows/audit.yml) reports through scripts/audit-issue.mjs. The reporting path runs at night at 4:37
// and nobody sees it, so an error in it would stay unnoticed exactly until the advisory it should warn about has hit someone. So
// the whole flow is tested with a replaced `gh`, above all the cases in which it could be silently wrong: a second issue instead of
// an addition, an issue that never closes, a run that reports "nothing checked" as clean.

const ROOT = join(__dirname, "..", "..");
const RUN_URL = "https://github.com/BajKasum/PromptPrinter/actions/runs/1";

/** Replaced `gh`: remembers every call, answers `issue list` with `open`. */
function fakeGh(open: { number: number; title: string }[] = []) {
  const calls: { args: string[]; stdin?: string }[] = [];
  const gh = (args: string[], stdin?: string) => {
    calls.push({ args, stdin });
    if (args[0] === "issue" && args[1] === "list") return JSON.stringify(open);
    return "";
  };
  return { gh, calls };
}

const verbs = (calls: { args: string[] }[]) => calls.map((c) => c.args.slice(0, 2).join(" "));

const TODAY = "2026-10-06";

describe("plan", () => {
  const cases: [string, Parameters<typeof plan>[0], ReturnType<typeof plan>][] = [
    ["Fehlschlag, noch kein Issue → anlegen", { failed: true, openIssue: null }, "create"],
    ["Fehlschlag, Issue offen → ergänzen (kein zweites)", { failed: true, openIssue: 7 }, "comment"],
    ["alles sauber, Issue offen → schließen", { failed: false, openIssue: 7 }, "close"],
    ["alles sauber, kein Issue → nichts", { failed: false, openIssue: null }, "none"],
  ];
  it.each(cases)("%s", (_name, state, expected) => {
    expect(plan(state)).toBe(expected);
  });
});

describe("run (der ganze Ablauf mit ersetztem gh)", () => {
  it("legt bei einem Fehlschlag EIN Issue an, mit Label, Titel und dem Protokoll", () => {
    const { gh, calls } = fakeGh();
    const result = run({
      status: "failure",
      log: "OFFEN  GHSA-zzzz  foo (high)",
      simulated: false,
      runUrl: RUN_URL,
      today: TODAY,
      gh,
    });
    expect(result.action).toBe("create");
    expect(verbs(calls)).toEqual(["issue list", "label create", "issue create"]);
    const create = calls.find((c) => c.args[1] === "create" && c.args[0] === "issue")!;
    expect(create.args).toEqual(expect.arrayContaining(["--title", TITLE, "--label", LABEL]));
    expect(create.stdin).toContain("OFFEN  GHSA-zzzz  foo (high)");
    expect(create.stdin).toContain(RUN_URL);
  });

  it("ergänzt bei einem Folgefehlschlag das offene Issue, statt ein zweites anzulegen", () => {
    const { gh, calls } = fakeGh([{ number: 12, title: TITLE }]);
    const result = run({ status: "failure", log: "x", simulated: false, runUrl: RUN_URL, today: TODAY, gh });
    expect(result.action).toBe("comment");
    expect(verbs(calls)).toEqual(["issue list", "issue comment"]);
    expect(calls[1].args[2]).toBe("12");
    expect(verbs(calls)).not.toContain("issue create");
  });

  it("schließt das Issue, sobald der Audit wieder sauber ist", () => {
    const { gh, calls } = fakeGh([{ number: 12, title: TITLE }]);
    const result = run({ status: "success", log: "", simulated: false, runUrl: RUN_URL, today: TODAY, gh });
    expect(result.action).toBe("close");
    expect(calls[1].args.slice(0, 3)).toEqual(["issue", "close", "12"]);
  });

  it("tut bei sauberem Lauf ohne offenes Issue nichts außer nachzusehen", () => {
    const { gh, calls } = fakeGh();
    const result = run({ status: "success", log: "", simulated: false, runUrl: RUN_URL, today: TODAY, gh });
    expect(result.action).toBe("none");
    expect(verbs(calls)).toEqual(["issue list"]);
  });

  it("zählt einen Lauf, der den Audit nie erreicht hat (skipped), als Fehlschlag, nie als sauber", () => {
    for (const status of ["skipped", "cancelled", "failure", ""]) {
      const { gh } = fakeGh();
      const result = run({ status, log: "", simulated: false, runUrl: RUN_URL, today: TODAY, gh });
      expect(result.failed, `status "${status}"`).toBe(true);
      expect(result.action, `status "${status}"`).toBe("create");
    }
  });

  it("fasst ein Issue mit gleichem Label, aber anderem Titel nie an", () => {
    const { gh, calls } = fakeGh([{ number: 3, title: "Von Hand angelegt, gleiches Label" }]);
    const result = run({ status: "failure", log: "x", simulated: false, runUrl: RUN_URL, today: TODAY, gh });
    expect(result.action).toBe("create");
    expect(verbs(calls)).not.toContain("issue comment");
    expect(verbs(calls)).not.toContain("issue close");
  });

  it("kennzeichnet eine Simulation als solche", () => {
    const { gh, calls } = fakeGh();
    run({ status: "failure", log: "SIMULATION", simulated: true, runUrl: RUN_URL, today: TODAY, gh });
    const create = calls.find((c) => c.args[0] === "issue" && c.args[1] === "create")!;
    expect(create.stdin).toMatch(/Simulation/);
  });
});

describe("excerpt und bodyFor", () => {
  it("kürzt ein langes Protokoll", () => {
    const out = excerpt("a".repeat(MAX_LOG_CHARS * 2));
    expect(out.length).toBeLessThan(MAX_LOG_CHARS + 50);
    expect(out).toMatch(/truncated/);
  });

  it("lässt drei Backticks aus fremdem Text nie den Codeblock beenden", () => {
    expect(excerpt("titel ``` ende")).not.toContain("```");
    const body = bodyFor({ log: "x ``` y", runUrl: RUN_URL, today: TODAY, simulated: false });
    // Exactly one opening and one closing fence.
    expect(body.match(/```/g)).toHaveLength(2);
  });

  it("sagt bei fehlendem Protokoll, was los ist, statt eines leeren Blocks", () => {
    expect(excerpt("")).toMatch(/no log/);
    expect(excerpt(undefined as unknown as string)).toMatch(/no log/);
  });

});

describe("audit.yml", () => {
  // On Windows git delivers the file with CRLF, the patterns below expect LF.
  const workflow = readFileSync(join(ROOT, ".github", "workflows", "audit.yml"), "utf8").replaceAll("\r\n", "\n");
  const code = workflow
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n");

  it("läuft täglich und von Hand, nie bei einem Push oder Pull Request", () => {
    expect(code).toMatch(/schedule:\s*\n\s*- cron:/);
    expect(code).toMatch(/workflow_dispatch:/);
    // A PR from a fork would otherwise get issue write rights close to foreign code, and a push would additionally check every branch (ci.yml does).
    expect(code).not.toMatch(/^\s*push:/m);
    expect(code).not.toMatch(/^\s*pull_request/m);
  });

  it("hat nur die Rechte, die es braucht: Quelltext lesen, Issues schreiben", () => {
    // The top-level block: lines indented by two spaces.
    const block = code.match(/^permissions:\n((?: {2}\S.*\n)+)/m);
    expect(block, "kein permissions-Block auf oberster Ebene").not.toBeNull();
    const entries = block![1]
      .split("\n")
      .filter(Boolean)
      .map((l) => l.trim());
    expect(entries.sort()).toEqual(["contents: read", "issues: write"]);
  });

  it("prüft mit dem Gate der CI (audit-gate.mjs), nicht mit einer eigenen Schwelle", () => {
    expect(code).toContain("node scripts/audit-gate.mjs");
    // Only executed commands count (the job name may mention "npm audit").
    expect(code).not.toMatch(/^\s*(?:-\s*)?run:.*npm audit|^\s+npm audit/m);
  });

  it("meldet auch dann, wenn der Audit scheitert oder gar nicht erst lief", () => {
    expect(code).toMatch(/continue-on-error:\s*true/);
    expect(code).toMatch(/if:\s*always\(\)/);
    expect(code).toMatch(/AUDIT_STATUS:\s*\$\{\{\s*steps\.audit\.outcome\s*\}\}/);
  });

  it("färbt den Lauf selbst rot, wenn der Audit nicht sauber war", () => {
    expect(code).toMatch(/if:\s*steps\.audit\.outcome != 'success'/);
  });

  it("legt den Test-Schalter als echten Boolean an", () => {
    expect(code).toMatch(/simulate_failure:[\s\S]*?type:\s*boolean/);
  });

  it("lässt zwei Läufe nicht gleichzeitig laufen (sonst zwei Issues)", () => {
    expect(code).toMatch(/concurrency:\s*\n\s*group:\s*audit\s*\n\s*cancel-in-progress:\s*false/);
  });
});
