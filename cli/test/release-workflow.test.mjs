import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Publishing is Kasum's decision (CLAUDE.md). So the workflow may only run on a tag someone sets by hand, signs in to npm
// via OIDC (a token in the repo would be a second way around him) and only stages the release: it is only out once he
// approves on npmjs.com.
const workflow = readFileSync(new URL("../../.github/workflows/cli-release.yml", import.meta.url), "utf8");
/** Without comment lines, so an explanation in the text neither satisfies nor violates anything. */
const code = workflow.split(/\r?\n/).filter((line) => !line.trimStart().startsWith("#")).join("\n");

test("der Release-Workflow startet nur mit einem Versions-Tag", () => {
  const trigger = /^on:\n([\s\S]*?)^\S/m.exec(code)?.[1];
  assert.equal(trigger?.trim(), 'push:\n    tags: ["cli-v*.*.*"]');
});

test("der Release-Workflow kennt kein npm-Token", () => {
  assert.doesNotMatch(code, /secrets\.|NODE_AUTH_TOKEN|NPM_TOKEN|_authToken/);
  assert.match(code, /^ {6}id-token: write$/m);
  assert.match(code, /^permissions:\n {2}contents: read\n/m);
});

test("der Release-Workflow veröffentlicht nie direkt, er legt mit Provenance zur Freigabe ab", () => {
  assert.match(code, /^ {8}run: npm stage publish --provenance --access public$/m);
  assert.doesNotMatch(code, /npm publish\b/);
});
