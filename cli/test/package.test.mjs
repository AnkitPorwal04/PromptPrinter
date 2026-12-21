import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

// npm itself says what `npm publish` would upload: the same list as when publishing, without writing anything. Only what
// the program needs to run belongs in the package. Tests, scripts, the acceptance test and above all an .env file do not,
// and npm does not leave out an .env in one of the "files" folders by itself.
function packedFiles() {
  // Via the shell, because npm is a .cmd file on Windows. The command is fixed; nothing is interpolated.
  const result = spawnSync("npm pack --dry-run --json --ignore-scripts", { cwd: ROOT, encoding: "utf8", shell: true, timeout: 60_000 });
  assert.equal(result.status, 0, result.stderr);
  const [pack] = JSON.parse(result.stdout);
  return pack.files.map((file) => file.path.replaceAll("\\", "/")).sort();
}

test("das Paket enthält nur Programm, Lizenz, README und package.json", () => {
  const files = packedFiles();
  const expected = [
    "LICENSE",
    "README.md",
    "bin/promptprinter.mjs",
    "package.json",
    ...readdirSync(join(ROOT, "src")).map((name) => `src/${name}`),
  ].sort();
  assert.deepEqual(files, expected);
  for (const file of files) {
    assert.doesNotMatch(file, /(^|\/)\.env/, file);
    assert.doesNotMatch(file, /^(test|scripts|acceptance|contract|\.github)\//, file);
  }
});
