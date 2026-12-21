#!/usr/bin/env node
// Checks whether the identifiers in backticks of an order appear in the checked commit (invented things, K2).
//   node eval/tools/check-identifiers.mjs --repo <folder> --commit <hash> <order.md> [--only-missing]
//
// Counts words in backticks that look like an identifier (letters, digits, _ . $ - : without spaces). Paths are checked by
// check-paths.mjs. An identifier that does not appear is not automatically invented: the order may propose new things
// ("new", "proposal"); the list is what a person has to look at. No value is ever printed, only the identifier from the order.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const options = { _: [] };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--only-missing") options.onlyMissing = true;
  else if (argv[i].startsWith("--")) options[argv[i].slice(2)] = argv[++i];
  else options._.push(argv[i]);
}
if (!options.repo || !options.commit || !options._[0]) {
  console.error("usage: node eval/tools/check-identifiers.mjs --repo <dir> --commit <hash> <file.md> [--only-missing]");
  process.exit(2);
}

const text = readFileSync(options._[0], "utf8");
const found = new Set();
for (const match of text.matchAll(/`([^`\n]{2,80})`/g)) {
  // Pull the names out of expressions like `can(role, permission)` or `a.b.c` one by one.
  for (const word of match[1].split(/[^A-Za-z0-9_$.:\-/]+/)) {
    const clean = word.replace(/^[.:\-/]+|[.:\-/]+$/g, "");
    if (clean.length < 3 || /^\d/.test(clean) || clean.includes("/")) continue;
    if (/^[A-Za-z_$][\w$.:-]*$/.test(clean)) found.add(clean);
  }
}

const present = (term) => {
  try {
    execFileSync("git", ["grep", "-q", "-F", "-e", term, options.commit, "--"], { cwd: options.repo, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

const rows = [...found].sort().map((term) => ({ term, present: present(term) }));
const missing = rows.filter((r) => !r.present);
if (!options.onlyMissing) console.log(`${rows.length} Bezeichner geprüft, ${rows.length - missing.length} vorhanden`);
for (const row of options.onlyMissing ? missing : rows.filter((r) => !r.present)) console.log(`fehlt: ${row.term}`);
if (!missing.length) console.log("alle vorhanden");
