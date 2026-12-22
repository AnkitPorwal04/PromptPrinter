import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, afterEach, beforeEach, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildPack, findGit, findSecrets, isDeniedPath, redactText, renderPack, searchRepo } from "../src/context.mjs";
import { clockAfter, clockWithTimeToSpare } from "./support/clock.mjs";

// src/context.mjs is a copy of skill/pp/scripts/context.mjs. The cases here are taken from skill/test/context.test.mjs as
// far as the program uses the parts: redaction, deny list, pack and search as a module. The program never calls check,
// save and doctor; their cases live there.
const SOURCE = new URL("../src/context.mjs", import.meta.url);
const temps = [];
after(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

// Values that look like secrets but are made up. They must not appear in any output.
const FAKE = {
  anthropic: "sk-ant-api03-FAKEFAKEFAKEFAKEFAKE1234",
  github: "ghp_FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE12",
  aws: "AKIAFAKEFAKEFAKE1234",
  password: "hunter2hunter2hunter2",
};

function git(cwd, ...args) {
  return execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function fixture(files, { commit = true, init = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "pp-fixture-"));
  temps.push(dir);
  if (init) git(dir, "init", "-q", "-b", "main");
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  if (init && commit) {
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "init");
  }
  return dir;
}

// Like emit in the script: every line through redaction.
const emitted = (text) => text.split("\n").map(redactText).join("\n");

describe("Herkunft", () => {
  test("die Kopie entspricht der festgehaltenen Quelle bis auf Kopf und export", () => {
    const pin = JSON.parse(readFileSync(new URL("../contract/context-pin.json", import.meta.url), "utf8"));
    const local = readFileSync(SOURCE, "utf8").replace(/\r\n/g, "\n");
    assert.ok(local.includes(pin.commit), "Commit im Kopf");
    assert.ok(local.includes(`Skill ${pin.skill}`), "Version im Kopf");
    const restored = local
      .replace(/^\/\/ ---- Copy: do not edit here -+\n[\s\S]*?^\/\/ ---- End of origin -+\n/m, "")
      .replace("\nexport function renderPack(", "\nfunction renderPack(");
    assert.equal(createHash("sha256").update(restored).digest("hex"), pin.sha256);
  });
});

describe("Schwärzen", () => {
  test("jedes Muster trifft und der Wert verschwindet", () => {
    const text = [
      "-----BEGIN RSA PRIVATE KEY-----",
      FAKE.anthropic,
      "sk-abcdefghijklmnopqrstuvwxyz123456",
      FAKE.github,
      "github_pat_abcdefghijklmnopqrstuvwxyz1234567",
      FAKE.aws,
      "AIza" + "A".repeat(35),
      "xoxb-1234567890-abcdef",
      "sk_live_" + "a".repeat(20),
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijkl",
      `password = "${FAKE.password}"`,
    ].join("\n");
    const out = redactText(text);
    for (const secret of [FAKE.anthropic, FAKE.github, FAKE.aws, FAKE.password, "sk-abcdefghijklmnopqrstuvwxyz123456"]) {
      assert.ok(!out.includes(secret), `Wert noch da: ${secret}`);
    }
    assert.equal(findSecrets(text).length, 11);
  });

  test("normaler Text und Verweise auf eine Quelle bleiben stehen", () => {
    const text = [
      "Der Task-Runner läuft. risk-assessment-framework-for-everything bleibt.",
      "token: process.env.API_TOKEN_VALUE",
      "password = <your-password-here>",
      "apiKey = ${SOME_LONG_ENV_VARIABLE}",
      "sk-kurz",
    ].join("\n");
    assert.deepEqual(findSecrets(text), []);
    assert.equal(redactText(text), text);
  });

  test("Zuweisungen mit längerem Schlüsselnamen, Anbieter-Token und URLs mit Passwort", () => {
    const values = {
      "AWS_SECRET_ACCESS_KEY=": "wJalrXUtnFEMIK7MDENGbPxRfiCYFAKEKEY",
      "SUPABASE_SERVICE_ROLE_KEY=": "a-fake-service-role-value",
      "PRIVATE_KEY=": "a-fake-private-key-value",
      "API_KEY_ENCRYPTION_KEY=": "a-fake-encryption-value",
      "SECRET_KEY_BASE=": "a-fake-secret-key-base",
      '"apiKey": "': "a-fake-json-api-key-value",
      'password = "': "$ecretPassw0rd123",
      "": "sb_secret_abcdefghijklmnopqrstuvwxyz",
    };
    // Assembled so GitHub's push protection does not block the made-up values as real tokens.
    const tokens = [
      "sbp_" + "0123456789abcdef".repeat(2) + "01234567",
      "npm_" + "abcdefghijklmnopqrstuvwxyz0123456789",
      "glpat-" + "abcdefghijklmnopqrst",
      "whsec_" + "abcdefghijklmnopqrstuvwxyz012345",
      "hf_" + "abcdefghijklmnopqrstuvwxyzABCDEFGH",
      "Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789",
    ];
    for (const [head, value] of Object.entries(values)) {
      const line = `${head}${value}`;
      assert.ok(!redactText(line).includes(value), `Wert noch da: ${line}`);
      assert.equal(findSecrets(line).length, 1, line);
    }
    for (const line of tokens) {
      assert.ok(!redactText(line).includes(line.split(" ").at(-1)), `Wert noch da: ${line}`);
      assert.equal(findSecrets(line).length, 1, line);
    }
    const url = "DATABASE_URL=postgres://admin:hunter2hunter2@db.example.com:5432/app";
    assert.ok(!redactText(url).includes("hunter2hunter2"));
    assert.match(redactText(url), /db\.example\.com/);
    assert.equal(findSecrets(url).length, 1);
  });

  test("der Körper eines privaten Schlüssels wird geschwärzt, Hash und Pfad bleiben", () => {
    const body = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7FAKEFAKEFAKE";
    assert.ok(!redactText(body).includes(body));
    assert.equal(findSecrets(body)[0].kind, "long encoded value");
    const fine = ["4451250e7b3d5deadf922504ef4a5861ee68aeb4", "src/features/Chat2/components/MessageList/MessageListItem"].join("\n");
    assert.equal(redactText(fine), fine);
    assert.deepEqual(findSecrets(fine), []);
  });

  test("Platzhalter, Code und Wörter mit Stichwort bleiben stehen", () => {
    const text = [
      "postgres://user:password@localhost:5432/app",
      "postgres://user:${DB_PASSWORD}@localhost:5432/app",
      "http://localhost:3000/pfad@version",
      "max_tokens: DEFAULT_MAX_TOKENS_VALUE",
      "TOKEN_URL=https://example.com/oauth/token",
      "apiKey: resolveApiKeyFromConfig(request)",
      "AWS_SECRET_ACCESS_KEY=$AWS_SECRET_ACCESS_KEY",
      "Der Bearer createClientForRequest gilt nur im Chat.",
    ].join("\n");
    assert.deepEqual(findSecrets(text), []);
    assert.equal(redactText(text), text);
  });

  test("SMTP_PASS, eine Redis-URL ohne Benutzer und ein Wert mit Klammer in Anführungszeichen werden geschwärzt", () => {
    const cases = [
      ["SMTP_PASS=Sommer-Regen-2026-Lang", "Sommer-Regen-2026-Lang"],
      ['DB_PASS: "Winter-Schnee-2026-Kurz"', "Winter-Schnee-2026-Kurz"],
      ['auth: { user: "finn", pass: "Herbst-Laub-2026-Bunt" }', "Herbst-Laub-2026-Bunt"],
      ["REDIS_URL=redis://:GeheimesRedisPasswort123@cache:6379/0", "GeheimesRedisPasswort123"],
      ['API_TOKEN="abc(123)def-geheim-456789"', "abc(123)def-geheim-456789"],
    ];
    for (const [line, value] of cases) {
      assert.ok(!redactText(line).includes(value), `Wert noch da: ${line}`);
      assert.equal(findSecrets(line).length, 1, line);
    }
    // Words ending in pass, addresses without a password or with a placeholder, and code without quotes stay.
    const fine = [
      "bypass: skip-the-cache-for-now",
      'compass = "north-north-west"',
      "REDIS_URL=redis://cache:6379/0",
      "REDIS_URL=redis://:password@localhost:6379",
      "token: resolveTokenFromConfig(request)",
    ].join("\n");
    assert.deepEqual(findSecrets(fine), []);
    assert.equal(redactText(fine), fine);
  });

  test("lange Zeilen bleiben schnell", () => {
    const started = Date.now();
    redactText("a".repeat(200 * 1024));
    // Many word boundaries in a run of URL-scheme characters: quadratic without a limit on the scheme.
    redactText("a.".repeat(100 * 1024));
    findSecrets("a_".repeat(100 * 1024));
    assert.ok(Date.now() - started < 2000, `${Date.now() - started} ms`);
  });

  test("Sperrliste nach Pfad", () => {
    for (const denied of [
      ".env", "app/.env.local", "x/id_rsa", "id_ed25519.pub", ".npmrc", "credentials.json", "secrets.yml", "a/b.pem", "k.key", "s.tfstate", ".aws/config", ".ssh/known_hosts", ".git/config",
      ".dev.vars", ".envrc", ".git-credentials", "terraform.tfvars", "infra/prod.tfvars", "kubeconfig", ".kube/config", ".docker/config.json", ".secrets/a",
      "service-account.json", "my_service_account_key.json", "app-firebase-adminsdk-x1.json", "google-credentials.json", "wp-config.php",
      "appsettings.Production.json", "secrets/prod.yaml", "deploy/secrets/db.env",
    ]) {
      assert.ok(isDeniedPath(denied), denied);
    }
    for (const fine of [".env.example", "src/environment.ts", "README.md", "src/keys.ts", "credits.md", "src/secrets/index.ts", "src/service-account.ts", "appsettings.json", "docker/config.json"]) {
      assert.ok(!isDeniedPath(fine), fine);
    }
    assert.ok(isDeniedPath("intern/plan.md", { denyPaths: ["intern/"] }));
  });
});

describe("pack und search als Modul", () => {
  let realClock;
  beforeEach(() => (realClock = clockWithTimeToSpare()));
  afterEach(() => realClock());

  test("Ordner ohne Git und ohne Manifest: nur der Name", () => {
    const dir = fixture({ "notizen.txt": "x\n" }, { init: false });
    const pack = buildPack(dir);
    assert.equal(pack.stack.length, 0);
    assert.match(renderPack(pack), /no project detected/);
    pack.hints.length = 0;
  });

  test("neue, nicht committete Datei steht in Status und Struktur", () => {
    const dir = fixture({ "package.json": "{}", "src/a.ts": "x\n" });
    writeFileSync(join(dir, "src", "neu.ts"), "y\n");
    const pack = buildPack(dir);
    assert.ok(pack.status.some((e) => e.path === "src/neu.ts" && e.code === "??"));
    assert.match(renderPack(pack), /src\/ \(2\)/);
    pack.hints.length = 0;
  });

  test("Ausgabe bleibt mit Stufe 3 unter 5000 Zeichen, auch bei grossem Repo", () => {
    const files = {};
    for (let i = 0; i < 40; i++) for (let j = 0; j < 14; j++) files[`mod${i}/sub${j}/f.ts`] = "x\n";
    const deps = {};
    for (let i = 0; i < 60; i++) deps[`pkg-${i}`] = "1.0.0";
    files["package.json"] = JSON.stringify({ dependencies: deps });
    const dir = fixture(files);
    for (let i = 0; i < 12; i++) git(dir, "commit", "-q", "--allow-empty", "-m", `Commit Nummer ${i} mit einem ziemlich langen Betreff, der gekuerzt werden soll ${"x".repeat(60)}`);
    const pack = buildPack(dir);
    const levels = [0, 1, 2, 3].map((level) => renderPack(pack, level).length);
    assert.ok(levels[3] <= 5000, `Stufe 3: ${levels[3]} Zeichen`);
    assert.ok(levels[3] < levels[0]);
    assert.match(renderPack(pack, 3), /\(\+\d+\)/);
    pack.hints.length = 0;
  });

  test("Geheimnisse in .env, config.js, Commit-Nachricht und README tauchen nicht auf", async () => {
    const dir = fixture({
      ".env": `API_KEY=${FAKE.anthropic}\n`,
      "config.js": `module.exports = { token: "${FAKE.github}" };\n`,
      "README.md": `Setup: export KEY=${FAKE.aws}\n`,
      "src/a.ts": "export {};\n",
    });
    git(dir, "commit", "-q", "--allow-empty", "-m", `bump ${FAKE.anthropic}`);
    const pack = buildPack(dir);
    const outputs = [renderPack(pack)];
    for (const terms of ["config,token,README,API_KEY", "KEY"]) {
      const result = await searchRepo(dir, terms, "M");
      outputs.push(result.results.flatMap((r) => [r.path, ...r.lines.map((l) => l.text)]).join("\n"));
    }
    pack.hints.length = 0;
    for (const out of outputs.map(emitted)) {
      for (const secret of [FAKE.anthropic, FAKE.github, FAKE.aws]) assert.ok(!out.includes(secret), `verrät ${secret}`);
    }
    assert.match(outputs[0], /\.env: deny list/);
  });

  test("Trefferzeilen höchstens drei je Datei und höchstens 160 Zeichen", async () => {
    const dir = fixture({ "a.ts": Array.from({ length: 9 }, () => `needle ${"y".repeat(300)}`).join("\n") });
    const [hit] = (await searchRepo(dir, "needle", "S")).results;
    assert.equal(hit.lines.length, 3);
    assert.ok(hit.lines.every((l) => l.text.length <= 160));
  });

  test("search lässt *_PASS, eine Redis-URL ohne Benutzer und einen Wert mit Klammer nicht durch", async () => {
    const compose = [
      "services:",
      "  app:",
      "    environment:",
      "      - SMTP_PASS=Sommer-Regen-2026-Lang",
      "      - REDIS_URL=redis://:GeheimesRedisPasswort123@cache:6379/0",
      '      - API_TOKEN="abc(123)def-geheim-456789"',
    ].join("\n");
    const dir = fixture({ "docker-compose.yml": `${compose}\n` });
    const result = await searchRepo(dir, "SMTP_PASS,REDIS_URL,API_TOKEN,DB_PASSWORD", "S");
    result.hints.length = 0;
    const out = emitted(result.results.flatMap((r) => [r.path, ...r.lines.map((l) => l.text)]).join("\n"));
    assert.match(out, /docker-compose\.yml/);
    for (const value of ["Sommer-Regen-2026-Lang", "GeheimesRedisPasswort123", "abc(123)def-geheim-456789"]) {
      assert.ok(!out.includes(value), value);
    }
  });

  test("erst schwärzen, dann kürzen: ein Geheimnis am Schnitt bleibt ganz verborgen", async () => {
    // The @ of the address lies behind the cut at 160 characters, the start of the password before it.
    const dir = fixture({ "config.ts": `${"x".repeat(120)} DATABASE_URL=postgres://admin:hunter2hunter2hunter2@db.example.com/app\n` });
    // Likewise the token in the subject, which is cut at 72 characters.
    git(dir, "commit", "-q", "--allow-empty", "-m", `Commit ${"y".repeat(56)} ${FAKE.github}`);
    const result = await searchRepo(dir, "DATABASE_URL", "S");
    result.hints.length = 0;
    const lines = result.results.flatMap((r) => r.lines.map((l) => l.text));
    assert.match(lines.join("\n"), /DATABASE_URL=/);
    assert.ok(!lines.some((l) => l.includes("hunter2")), lines.join("\n"));
    const pack = buildPack(dir);
    pack.hints.length = 0;
    const out = emitted(renderPack(pack));
    assert.match(out, /Commit y+ /);
    assert.ok(!out.includes(FAKE.github.slice(0, 7)), out);
  });

  test("Sperrliste, Lockfiles und gebaute Ordner liefern keine Treffer", async () => {
    const dir = fixture({
      ".env": "needle=1\n",
      "secrets.json": "needle\n",
      "package-lock.json": "needle\n",
      "dist/app.js": "needle\n",
      "src/ok.ts": "needle\n",
    });
    const paths = (await searchRepo(dir, "needle", "XL")).results.map((r) => r.path);
    assert.deepEqual(paths, ["src/ok.ts"]);
  });

  test("ohne Git: Durchlauf mit Ignorierliste", async () => {
    const dir = fixture({ "package.json": "{}", "package-lock.json": "needle\n", "src/a.min.js": "needle\n", "src/a.ts": "needle\n", "node_modules/x/index.js": "needle\n", ".env": "needle\n" }, { init: false });
    const paths = (await searchRepo(dir, "needle", "M")).results.map((r) => r.path);
    assert.deepEqual(paths, ["src/a.ts"]);
  });
});

describe("Zeitgrenze von pack und search", () => {
  const files = { "package.json": JSON.stringify({ dependencies: { next: "16.0.0" } }), "src/a.ts": "needle\n" };

  // The clock jumps, so the limit is checked to the millisecond and nobody waits for it.
  function at(ms, run) {
    const realClock = clockAfter(ms);
    try {
      return run();
    } finally {
      realClock();
    }
  }

  test("pack: nach mehr als 2500 ms ohne Dateiliste, mit Hinweis, das Manifest bleibt", () => {
    const dir = fixture(files);
    const late = at(2501, () => buildPack(dir));
    assert.deepEqual(late.structure, []);
    assert.ok(late.skipped.some((s) => s.reason === "time limit reached"));
    assert.deepEqual(late.stack.map((d) => d.name), ["next"]);
  });

  test("pack: genau 2500 ms sind noch in der Zeit", () => {
    const pack = at(2500, () => buildPack(fixture(files)));
    assert.ok(pack.structure.length > 0);
    assert.ok(!pack.skipped.some((s) => s.reason === "time limit reached"));
  });

  test("search ohne Git: nach mehr als 1500 ms bricht der Durchlauf mit Hinweis ab, bei genau 1500 nicht", async () => {
    const dir = fixture(files, { init: false });
    const late = await at(1501, () => searchRepo(dir, "needle", "M"));
    assert.deepEqual(late.results, []);
    assert.ok(late.hints.includes("search time limit reached: the walk stopped early"));
    late.hints.length = 0;
    const inTime = await at(1500, () => searchRepo(dir, "needle", "M"));
    assert.deepEqual(inTime.results.map((r) => r.path), ["src/a.ts"]);
    assert.deepEqual(inTime.hints, []);
  });
});

describe("git nie aus dem Projektordner", () => {
  const gitName = process.platform === "win32" ? "git.exe" : "git";

  test("findGit sucht nur in absoluten Ordnern des PATH, nicht im Arbeitsordner", () => {
    const dir = fixture({}, { init: false });
    const sub = join(dir, "sub");
    mkdirSync(sub);
    for (const folder of [dir, sub]) writeFileSync(join(folder, gitName), "", { mode: 0o755 });
    // Empty and relative entries that point from the working directory exactly where git lies: still not found.
    const before = process.cwd();
    process.chdir(dir);
    try {
      assert.equal(findGit({ PATH: [".", "", "sub", join(dir, "fehlt")].join(delimiter) }), null);
    } finally {
      process.chdir(before);
    }
    assert.equal(findGit({ PATH: [join(dir, "fehlt"), sub].join(delimiter) }), join(sub, gitName));
    assert.equal(findGit({ PATH: `"${sub}"` }), join(sub, gitName));
  });

  test("eine git-Datei im Projekt läuft nie mit, auch nicht über einen leeren Eintrag im PATH", () => {
    const dir = fixture({ "package.json": "{}", "src/a.ts": "needle\n" });
    const marker = join(dir, "gepflanzt.txt");
    if (process.platform === "win32") {
      // Harmless: a copy of cmd.exe. If it ran, its output would be in the result instead of git's facts.
      copyFileSync(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe"), join(dir, "git.exe"));
    } else {
      writeFileSync(join(dir, "git"), `#!/bin/sh\necho gepflanzt > '${marker}'\n`, { mode: 0o755 });
    }
    // Without the variable that makes Windows skip the working directory; elsewhere an empty PATH entry means it.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toLowerCase() !== "nodefaultcurrentdirectoryinexepath"));
    if (process.platform !== "win32") env.PATH = `${delimiter}${process.env.PATH}`;
    const json = (...args) => {
      const result = spawnSync(process.execPath, [fileURLToPath(SOURCE), ...args, "--cwd", dir, "--format", "json"], { cwd: dir, env, encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(result.stdout);
    };
    const pack = json("pack");
    assert.equal(existsSync(marker), false, "die Datei aus dem Projekt ist gelaufen");
    assert.equal(pack.root, realpathSync.native(dir).replaceAll("\\", "/"));
    assert.equal(pack.repo.branch, "main");
    assert.deepEqual(json("search", "--terms", "needle").results.map((r) => r.path), ["src/a.ts"]);
  });
});

describe("Bauweise", () => {
  const source = readFileSync(SOURCE, "utf8");

  test("kein Netzwerk: kein Import von net, http, https, dns, tls, dgram, kein fetch", () => {
    assert.doesNotMatch(source, /from\s+["']node:(net|http|https|http2|dns|tls|dgram)["']/);
    assert.doesNotMatch(source, /require\(["'](net|http|https|dns)["']\)/);
    assert.doesNotMatch(source, /\bfetch\s*\(/);
    assert.doesNotMatch(source, /\bWebSocket\b|XMLHttpRequest/);
  });

  test("Git nur über Argumentlisten, keine Shell", () => {
    assert.doesNotMatch(source, /\bexec\s*\(|\bexecSync\s*\(|shell\s*:\s*true|spawn(Sync)?\s*\([^)]*shell/);
    assert.doesNotMatch(source, /child_process["']\s*;?[\s\S]*\bexec\b[^FSa-z]/);
  });

  test("keine Laufzeit-Abhängigkeiten: nur node:-Module", () => {
    const imports = [...source.matchAll(/^import .* from "([^"]+)"/gm)].map((m) => m[1]);
    assert.ok(imports.length > 0);
    assert.ok(imports.every((i) => i.startsWith("node:")), imports.join(", "));
  });
});
