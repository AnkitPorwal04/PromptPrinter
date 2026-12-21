#!/usr/bin/env node
// Entry point. The version check comes before loading the program, so an outdated Node gets a clear sentence instead of a
// syntax error from a file nobody knows.
const major = Number(process.versions.node.split(".")[0]);
if (major < 22) {
  console.error(`PromptPrinter needs Node 22 or newer, this is Node ${process.versions.node}.`);
  process.exit(1);
}

const { main } = await import("../src/cli.mjs");
process.exitCode = await main(process.argv.slice(2));
