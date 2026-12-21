// `node --check` for all sources, platform-independent (npm's shell has no globs on Windows).
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const files = ["bin", "src", "scripts", "test", join("test", "support"), "acceptance"].flatMap((dir) =>
  readdirSync(dir)
    .filter((name) => name.endsWith(".mjs"))
    .map((name) => join(dir, name))
);
for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], { stdio: "inherit" });
  if (result.status !== 0) process.exit(1);
}
console.log(`${files.length} Dateien geprüft`);
