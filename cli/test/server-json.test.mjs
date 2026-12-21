import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// server.json is the entry in the MCP registry (registry.modelcontextprotocol.io) that mcp-publisher publishes from this
// folder. The registry only accepts it if the npm package carries the same name in "mcpName", and a published entry cannot
// be changed per version: name, version and command must be right beforehand.
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const readJson = (name) => JSON.parse(readFileSync(join(ROOT, name), "utf8"));
const pkg = readJson("package.json");
const server = readJson("server.json");

test("der Name im Register steht als mcpName im Paket, im Namensraum des GitHub-Kontos", () => {
  assert.equal(server.name, pkg.mcpName);
  // Login via GitHub only allows names under the account name, and case matters.
  assert.match(server.name, /^io\.github\.BajKasum\/[a-zA-Z0-9._-]+$/);
});

test("der Eintrag nennt das Paket auf npm in der Version aus package.json", () => {
  assert.equal(server.version, pkg.version);
  assert.deepEqual(
    server.packages.map((p) => [p.registryType, p.identifier, p.version, p.transport.type]),
    [["npm", pkg.name, pkg.version, "stdio"]]
  );
});

test("Titel und Beschreibung passen ins Register (höchstens 100 Zeichen)", () => {
  for (const text of [server.title, server.description]) {
    assert.ok(text.length >= 1 && text.length <= 100, `${text.length} Zeichen: ${text}`);
  }
});

test("die Argumente aus dem Eintrag starten den MCP-Server", () => {
  const args = server.packages[0].packageArguments.map((argument) => {
    assert.equal(argument.type, "positional");
    return argument.value;
  });
  const request = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "0" } },
  };
  const result = spawnSync(process.execPath, [join(ROOT, pkg.bin.promptprinter), ...args], {
    input: `${JSON.stringify(request)}\n`,
    encoding: "utf8",
    timeout: 20_000,
    // Neither the own login nor another server should leak into the test.
    env: { ...process.env, PROMPTPRINTER_URL: "", PROMPTPRINTER_CONFIG_DIR: join(tmpdir(), "promptprinter-server-json") },
  });
  assert.equal(result.status, 0, result.stderr);
  const reply = JSON.parse(result.stdout.split("\n")[0]);
  assert.equal(reply.result.serverInfo.name, "promptprinter");
  assert.equal(reply.result.serverInfo.version, server.version);
});
