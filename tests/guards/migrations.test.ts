import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FILE_NAME_CAP } from "@/features/projects/lib/context-budgets";

// Pins the conventions by which the migrations in this project are written.
// ─── Why this guard exists ──────────────────────────────────────────────────
// The occasion was a suspicion that proved FALSE when measured, and that is the real point. Production carries three migrations
// for which there is no file of the same name:
//   project_files_storage_limits_fix_scoping · byok_active_provider_select_grant
//   · storage_rls_initplan_revert
// That looks like drift. It isn't: 0029 already carries the scoping fix in its file text, 0030 the grant, 0036 the revert;
// production just saw more intermediate steps than the repo has files, and later migrations overwrite earlier ones anyway. The end
// state is reproducible from 0001 → n.
// That was established by hand, in half a dozen queries. Exactly THAT is the gap: nothing held this equivalence. A schema dump
// would be the obvious answer and the wrong one: it needs a DB connection that neither the CI nor a freshly cloned repo has, and
// would be exactly the sort of artefact that asserts instead of checking.
// So instead: check the properties that make a migration reproducible at all, idempotence and the safety measures this project ties
// to every new table. Runs without a database, runs in the CI, stands out when writing the next migration.
// One peculiarity worth recording here: 0001_init is NOT in production's migration history (which starts at 0002). It was applied
// there before tracking. Harmless for the end state, but whoever ever points the Supabase CLI at this project should know that it considers 0001 unapplied.

const DIR = join(process.cwd(), "supabase", "migrations");

/**
 * Deliberate exceptions, each with a reason.
 * Both concern the same file for the same reason: 0001 is the original version, which didn't yet know the conventions, and the two
 * migrations directly after it make up for exactly that, 0002 the grants, 0003 the hardening. So the exceptions describe history,
 * no open defect. They stand here by name instead of "skip the first file", so a second file with the same problem stands out.
 */
const EXEMPT_SEARCH_PATH: Record<string, string> = {
  "0001_init.sql": "0003_harden_functions.sql haertet diese Funktionen nach",
};

const EXEMPT_GRANT: Record<string, string> = {
  "0001_init.sql": "0002_grant_table_privileges.sql vergibt die Rechte nach",
};

function migrationFiles(): string[] {
  return readdirSync(DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

function read(file: string): string {
  return readFileSync(join(DIR, file), "utf8");
}

/** Comments out, so an explanatory text triggers no rule. */
function withoutComments(sql: string): string {
  return sql
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
}

/** Per function the latest version across all migrations: the end state the database has. */
function latestFunctions(): Map<string, { file: string; body: string }> {
  const latest = new Map<string, { file: string; body: string }>();
  for (const file of migrationFiles()) {
    const sql = withoutComments(read(file));
    for (const m of sql.matchAll(/create (?:or replace )?function\s+([\w.]+)\s*\([^)]*\)[\s\S]*?\bas \$\$([\s\S]*?)\$\$/gi)) {
      latest.set(m[1].toLowerCase(), { file, body: m[2] });
    }
  }
  return latest;
}

/** Names under which triggers point to their transition tables (`referencing old table as …`). */
function transitionTableNames(): string[] {
  const names = new Set<string>();
  for (const file of migrationFiles()) {
    for (const m of withoutComments(read(file)).matchAll(/\b(?:old|new)\s+table\s+as\s+(\w+)/gi)) {
      names.add(m[1].toLowerCase());
    }
  }
  return [...names];
}

/**
 * Queries of a plpgsql function that read transition tables in a join, without EXECUTE. Dynamic SQL (`execute $tag$ … $tag$`,
 * strings) doesn't count, it is planned anew on every call. A query ends at `;` or, as the head of a loop, at `loop`.
 */
function fixedTransitionJoins(body: string, names: string[]): string[] {
  if (names.length === 0) return [];
  const alt = names.join("|");
  const fixed = body.replace(/\bexecute\s+(\$\w*\$)[\s\S]*?\1/gi, " ").replace(/'(?:[^']|'')*'/g, "''");
  const reads = new RegExp(`\\b(?:from|join)\\s+(?:${alt})\\b`, "i");
  const commaJoin = new RegExp(`\\bfrom\\s+(?:${alt})\\b(?:\\s+(?:as\\s+)?\\w+)?\\s*,`, "i");
  return fixed
    .split(/;|\bloop\b/i)
    .filter((q) => reads.test(q) && (/\bjoin\b/i.test(q) || commaJoin.test(q)))
    .map((q) => q.replace(/\s+/g, " ").trim());
}

describe("Migrations-Konventionen", () => {
  it("nummeriert luecken- und dublettenfrei ab 0001", () => {
    const numbers = migrationFiles().map((f) => Number(f.slice(0, 4)));
    expect(numbers.length).toBeGreaterThan(0);
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
  });

  // A migration must be allowed to run a second time without failing: exactly that makes it possible to reconstruct from the files a
  // state already present in production instead of working around it.
  it("legt keine Policy an, ohne sie vorher wegzuraeumen", () => {
    const offenders = migrationFiles().filter((file) => {
      const sql = withoutComments(read(file));
      const creates = (sql.match(/^create policy/gim) ?? []).length;
      const drops = (sql.match(/^drop policy if exists/gim) ?? []).length;
      return creates > drops;
    });

    expect(
      offenders,
      "Diese Migrationen legen eine Policy an, ohne davor `drop policy if " +
        "exists` zu schreiben. Beim zweiten Lauf scheitern sie:\n  " +
        offenders.join("\n  ")
    ).toEqual([]);
  });

  it("legt Indizes und Tabellen nur mit `if not exists` an", () => {
    const offenders: string[] = [];
    for (const file of migrationFiles()) {
      const sql = withoutComments(read(file));
      for (const match of sql.matchAll(/^create (index|table)(?! if not exists)/gim)) {
        offenders.push(`${file}: ${match[0]}`);
      }
    }
    expect(offenders, `Nicht wiederholbar:\n  ${offenders.join("\n  ")}`).toEqual([]);
  });

  // CLAUDE.md's own rule: "give new tables policy + grant". A table without RLS is readable in the Supabase model for anyone who has the anon key, and that stands in the client bundle.
  it("schaltet fuer jede neue Tabelle RLS ein und vergibt Rechte", () => {
    const offenders: string[] = [];
    for (const file of migrationFiles()) {
      const sql = withoutComments(read(file));
      if (!/^create table/im.test(sql)) continue;
      if (!/enable row level security/i.test(sql)) offenders.push(`${file}: kein RLS`);
      if (!EXEMPT_GRANT[file] && !/^grant /im.test(sql)) offenders.push(`${file}: kein Grant`);
    }
    expect(offenders, `\n  ${offenders.join("\n  ")}`).toEqual([]);
  });

  // Hardening from 0003: without a fixed search_path a function can execute foreign code through a planted schema path.
  it("bindet jede Funktion an ein festes search_path", () => {
    const offenders = migrationFiles().filter((file) => {
      if (EXEMPT_SEARCH_PATH[file]) return false;
      const sql = withoutComments(read(file));
      return /create or replace function/i.test(sql) && !/set search_path/i.test(sql);
    });

    expect(
      offenders,
      `Funktion ohne festes search_path:\n  ${offenders.join("\n  ")}`
    ).toEqual([]);
  });

  // Postgres gives CREATE FUNCTION the right EXECUTE to PUBLIC, and every role (anon included) implicitly belongs to it. A bare
  // `grant execute ... to authenticated` therefore still makes the function callable for anon. Noticed only on measuring, twice:
  // project_summaries() (0032) and set_active_byok_provider() (0046). Pinned here: whoever grants a function to authenticated must revoke it from PUBLIC somewhere.
  it("entzieht jeder an authenticated vergebenen Funktion das Recht von PUBLIC", () => {
    const granted = new Set<string>();
    const revokedFromPublic = new Set<string>();

    for (const file of migrationFiles()) {
      const sql = withoutComments(read(file));
      for (const m of sql.matchAll(
        /^grant\s+execute\s+on\s+function\s+([\w.]+)\s*\([^)]*\)\s+to\s+[^;]*\bauthenticated\b/gim
      )) {
        granted.add(m[1]);
      }
      for (const m of sql.matchAll(
        /^revoke\s+execute\s+on\s+function\s+([\w.]+)\s*\([^)]*\)\s+from\s+[^;]*\bpublic\b/gim
      )) {
        revokedFromPublic.add(m[1]);
      }
    }

    const offenders = [...granted].filter((fn) => !revokedFromPublic.has(fn));
    expect(
      offenders,
      "An authenticated vergeben, aber nie von PUBLIC entzogen (dann ist die " +
        "Funktion auch fuer anon aufrufbar):\n  " +
        offenders.join("\n  ")
    ).toEqual([]);
  });

  // #158: the profile picture upload is removed, so should its rights be. The guard pins the end state, not just this file: no later migration recreates the write rights.
  it("raeumt die Rechte des entfernten Profilbild-Uploads ab und legt sie nie wieder an", () => {
    const sql = withoutComments(read("0048_drop_avatar_upload_remnants.sql"));
    expect(sql).toMatch(/drop policy if exists avatars_owner_insert on storage\.objects/i);
    expect(sql).toMatch(/drop policy if exists avatars_owner_update on storage\.objects/i);
    expect(sql).toMatch(/set public = false\s+where id = 'avatars'/i);
    expect(sql).toMatch(/revoke update \(avatar_url\) on public\.profiles from authenticated/i);

    const later = migrationFiles().filter((f) => f > "0048");
    const regranted = later.filter((file) => {
      const text = withoutComments(read(file));
      return (
        /create policy avatars_owner_(insert|update)/i.test(text) ||
        /grant update \([^)]*avatar_url/i.test(text)
      );
    });
    expect(
      regranted,
      "Diese Migrationen vergeben die Schreibrechte am Avatar neu:\n  " + regranted.join("\n  ")
    ).toEqual([]);
  });

  // #136: a foreign key without an index makes every deletion of the account (set null) a full scan.
  it("indiziert billing_events.user_id, den Fremdschluessel auf auth.users", () => {
    const sql = withoutComments(read("0047_billing_events_user_index.sql"));
    expect(sql).toMatch(
      /create index if not exists billing_events_user_idx\s+on public\.billing_events \(user_id\)/i
    );
  });

  // #140: `generations` is `saved_prompts`, and the remains of the generation pipeline are gone. The guard pins the end state: no later migration creates the old names or columns.
  it("benennt generations in saved_prompts um und raeumt die Pipeline-Reste ab", () => {
    const sql = withoutComments(read("0049_saved_prompts.sql"));
    expect(sql).toMatch(/alter table public\.generations rename to saved_prompts/i);
    for (const column of ["model", "latency_ms", "tokens_in", "tokens_out"]) {
      expect(sql, column).toMatch(new RegExp(`drop column if exists ${column}\\b`, "i"));
    }
    expect(sql).toMatch(/alter table public\.projects drop column if exists status/i);
    expect(sql).toMatch(/profiles_plan_check check \(plan in \('free', 'pro'\)\)/i);
    // project_summaries() reads the new table and keeps its rights.
    expect(sql).toMatch(/from public\.saved_prompts/i);
    expect(sql).not.toMatch(/from public\.generations/i);
    expect(sql).toMatch(/revoke execute on function public\.project_summaries\(\) from public/i);

    const later = migrationFiles().filter((f) => f.slice(0, 4) > "0049");
    const revived = later.filter((file) =>
      /(create|alter) table (if not exists )?public\.generations\b|add column (if not exists )?(model|latency_ms|tokens_in|tokens_out)\b/i.test(
        withoutComments(read(file))
      )
    );
    expect(revived, "Diese Migrationen holen Altes zurueck:\n  " + revived.join("\n  ")).toEqual([]);
  });

  // Command-line sign-in by device code: the table belongs to the server alone. A right for anon or authenticated would turn the
  // device code (stored only as a hash) and the approval into something a user could set themselves from the browser console.
  it("haelt cli_device_requests fuer den Browser zu: RLS, keine Rechte, Hash, kurze Frist", () => {
    const sql = withoutComments(read("0050_cli_device_requests.sql"));
    expect(sql).toMatch(/alter table public\.cli_device_requests enable row level security/i);
    expect(sql).toMatch(/revoke all on public\.cli_device_requests from anon, authenticated/i);
    expect(sql).toMatch(/grant select, insert, update, delete on public\.cli_device_requests to service_role/i);
    // No grant to anon, authenticated or public, in any line.
    expect(sql).not.toMatch(/^grant[^;]*\bto\b[^;]*\b(anon|authenticated|public)\b/gim);
    // The policy allows the browser nothing.
    expect(sql).toMatch(/for all to anon, authenticated\s+using \(false\)\s+with check \(false\)/i);
    // The device code exists only as SHA-256, the deadline is ten minutes.
    expect(sql).toMatch(/device_code_hash text not null unique/i);
    expect(sql).toMatch(/device_code_hash ~ '\^\[0-9a-f\]\{64\}\$'/i);
    expect(sql).toMatch(/expires_at timestamptz not null default now\(\) \+ interval '10 minutes'/i);
    // pending has no user, every decision has one.
    expect(sql).toMatch(/\(status = 'pending'\) = \(user_id is null\)/i);
  });

  // Versions of saved prompts: only the database writes them. A write right for authenticated or the server would make the history
  // forgeable, a trigger without a comparison of the text would create one on every rename.
  it("haelt saved_prompt_versions nur zum Anhaengen, geschrieben allein vom Trigger", () => {
    const sql = withoutComments(read("0061_saved_prompt_versions.sql"));
    expect(sql).toMatch(/alter table public\.saved_prompt_versions enable row level security/i);
    expect(sql).toMatch(/revoke all on public\.saved_prompt_versions from anon, authenticated, service_role;/i);
    expect(sql).toMatch(/^grant select on public\.saved_prompt_versions to authenticated, service_role;$/im);
    // Exactly one policy on the table, read only, own rows only.
    const policies = [...sql.matchAll(/create policy \w+ on public\.saved_prompt_versions\s+([^;]*);/gi)];
    expect(policies).toHaveLength(1);
    expect(policies[0][1]).toMatch(/^for select to authenticated\s+using \(\(select auth\.uid\(\)\) = user_id\)$/i);
    // The function writes as owner, fixed search_path, callable by nobody.
    const fn = sql.slice(sql.indexOf("create or replace function public.log_saved_prompt_versions()"));
    expect(fn).toMatch(/^create or replace function public\.log_saved_prompt_versions\(\)\s+returns trigger\s+language plpgsql\s+security definer\s+set search_path = ''/i);
    expect(sql).toMatch(/revoke execute on function public\.log_saved_prompt_versions\(\) from public, anon, authenticated;/i);
    // An update creates a version only when the text changed, not on renaming.
    expect(fn).toMatch(/join old_rows o on o\.id = n\.id\s+where n\.outputs->>'prompt' is distinct from o\.outputs->>'prompt'\s+\$sql\$;/i);
    // Both inserts through EXECUTE: a plan kept per connection from a call with one row would make an update over many prompts many times slower (comment in the migration).
    expect(fn.slice(0, fn.indexOf("end;\n$$;")).match(/execute \$sql\$\s+insert into public\.saved_prompt_versions/gi)).toHaveLength(2);
    expect(sql).toMatch(/create trigger saved_prompts_version_log_insert after insert on public\.saved_prompts\s+referencing new table as new_rows\s+for each statement execute function public\.log_saved_prompt_versions\(\);/i);
    expect(sql).toMatch(/create trigger saved_prompts_version_log_update after update on public\.saved_prompts\s+referencing old table as old_rows new table as new_rows\s+for each statement execute function public\.log_saved_prompt_versions\(\);/i);
    // Existing rows as version 1, and a version goes with its prompt.
    expect(sql).toMatch(/select p\.id, p\.user_id, 1, coalesce\(p\.outputs->>'prompt', ''\), p\.created_at\s+from public\.saved_prompts p/i);
    expect(sql).toMatch(/foreign key \(prompt_id, user_id\)\s+references public\.saved_prompts \(id, user_id\) on delete cascade/i);

    const later = migrationFiles().filter((f) => f.slice(0, 4) > "0061");
    const writable = later.filter((file) =>
      /grant [^;]*\b(insert|update|delete|all)\b[^;]* on (table )?public\.saved_prompt_versions/i.test(
        withoutComments(read(file))
      )
    );
    expect(writable, "Diese Migrationen vergeben Schreibrechte am Verlauf:\n  " + writable.join("\n  ")).toEqual([]);
  });

  // plpgsql keeps the plan of a fixed query per connection, planned at the first call with the row counts of that call's
  // transition tables. If that was a statement over one row, the same plan later joins thousands of rows row by row (measured for
  // 0062: an update over 5,000 prompts many times slower). A join over transition tables therefore runs through EXECUTE, which plans
  // anew on every call. The latest version of each function is checked, older migrations stay as they ran.
  it("erkennt einen festen Join über Transition-Tabellen und lässt EXECUTE durch", () => {
    const names = ["new_rows", "old_rows"];
    const loopHead = "for a in select distinct n.user_id from new_rows n join old_rows o on o.id = n.id order by 1 loop";
    expect(fixedTransitionJoins(`begin ${loopHead} perform 1; end loop; end;`, names)).toHaveLength(1);
    expect(fixedTransitionJoins("insert into t select n.id from new_rows n, old_rows o where o.id = n.id;", names)).toHaveLength(1);
    expect(fixedTransitionJoins("insert into t select n.id from public.x x join new_rows n on n.id = x.id;", names)).toHaveLength(1);
    expect(fixedTransitionJoins("for a in execute $sql$ select n.user_id from new_rows n join old_rows o on o.id = n.id $sql$ loop", names)).toEqual([]);
    expect(fixedTransitionJoins("for a in select distinct user_id from new_rows order by user_id loop", names)).toEqual([]);
    expect(fixedTransitionJoins("select count(*) from public.saved_prompts s join public.projects p on p.id = s.project_id;", names)).toEqual([]);
  });

  // 0062 changes in the byte limit on update only how the loop finds its accounts. Lock, sum, message, security invoker, search_path, rights and trigger stay as in 0058.
  it("plant die Byte-Grenze beim Ändern per EXECUTE und ändert sonst nichts an 0058", () => {
    const fn = (file: string): string => {
      const sql = withoutComments(read(file));
      const start = sql.indexOf("create or replace function public.enforce_saved_prompts_bytes_on_update()");
      expect(start, file).toBeGreaterThan(-1);
      return sql.slice(start, sql.indexOf("$$;", start) + 3).replace(/\s+/g, " ");
    };
    const before = fn("0058_saved_prompts_ceiling_on_update.sql");
    const after = fn("0062_saved_prompts_ceiling_execute.sql");
    expect(after).toMatch(/for account in execute \$sql\$ select distinct n\.user_id from new_rows n join old_rows o .* \$sql\$ loop/);
    expect(after.replace(/execute \$sql\$ (.*?) \$sql\$ loop/, "$1 loop")).toBe(before);

    const sql = withoutComments(read("0062_saved_prompts_ceiling_execute.sql"));
    expect(sql).toMatch(/^revoke execute on function public\.enforce_saved_prompts_bytes_on_update\(\) from public, anon, authenticated;$/im);
    expect(sql).not.toMatch(/\b(create|drop) trigger\b/i);
  });

  it("liest Transition-Tabellen in einem Join nur per EXECUTE", () => {
    const names = transitionTableNames();
    expect(names).toEqual(expect.arrayContaining(["new_rows", "old_rows"]));
    const offenders = [...latestFunctions()].flatMap(([fn, { file, body }]) =>
      fixedTransitionJoins(body, names).map((q) => `${fn} (${file}): ${q}`)
    );
    expect(
      offenders,
      "Feste Abfrage mit Join über Transition-Tabellen (per EXECUTE schreiben, siehe 0061 und 0062):\n  " +
        offenders.join("\n  ")
    ).toEqual([]);
  });

  // #379: which rights anon and authenticated have stands entirely in the migrations. Without `revoke all` the database's default
  // rights would apply, which depending on the installation give more than the policies should.
  it("entzieht jeder Tabelle in einer Migration alle Rechte von anon und authenticated", () => {
    const all = migrationFiles().map((file) => withoutComments(read(file))).join("\n");
    const tables = new Set([...all.matchAll(/^create table if not exists public\.(\w+)/gim)].map((m) => m[1]));
    for (const [, from, to] of all.matchAll(/alter table public\.(\w+) rename to (\w+)/gi)) {
      tables.delete(from);
      tables.add(to);
    }
    for (const [, dropped] of all.matchAll(/^drop table if exists public\.(\w+)/gim)) tables.delete(dropped);
    const revoked = new Set(
      [...all.matchAll(/^revoke all on (?:table )?public\.(\w+) from ([^;]+);/gim)]
        .filter(([, , roles]) => /\banon\b/.test(roles) && /\bauthenticated\b/.test(roles))
        .map((m) => m[1])
    );
    expect(tables.size).toBeGreaterThan(10);
    expect(
      [...tables].filter((table) => !revoked.has(table)).sort(),
      "Tabellen ohne `revoke all on public.<tabelle> from anon, authenticated`"
    ).toEqual([]);
  });

  it("vergibt in 0065 je Tabelle genau die Rechte der App, ohne Policy for all", () => {
    const sql = withoutComments(read("0065_explicit_table_privileges.sql")).replace(/\s+/g, " ");
    const grants = [...sql.matchAll(/grant (.+?) on public\.(\w+) to ([^;]+);/g)].map(
      ([, rights, table, role]) => `${table} ${role}: ${rights}`
    );
    expect(grants.sort()).toEqual(
      [
        "conversations authenticated: select, insert, update, delete",
        "message_attachments authenticated: select",
        "messages authenticated: select, insert, delete",
        "profiles authenticated: select",
        "profiles authenticated: update (display_name, settings, about_me)",
        "project_brains authenticated: select",
        "project_files authenticated: select, insert, delete",
        "projects authenticated: select, insert, update, delete",
        "saved_prompts authenticated: select, insert, delete",
        "saved_prompts authenticated: update (outputs)",
        "user_api_keys authenticated: select (id, user_id, provider, label, base_url, model, created_at, is_active)",
      ].sort()
    );
    expect(sql).not.toMatch(/create policy \w+ on public\.\w+ for all/);
    for (const table of ["project_files", "project_brains", "user_api_keys"]) {
      expect(sql).toContain(`drop policy if exists ${table}_owner on public.${table};`);
    }
  });

  // #377: the browser may delete chats, their files stay. If the quota counted rows, it would be free with that.
  it("zählt das Anhang-Kontingent über die Objekte im eigenen Ordner", () => {
    const fn = latestFunctions().get("public.attachment_bytes_used");
    expect(fn?.body).toMatch(
      /from storage\.objects o\s+where o\.bucket_id = 'chat-attachments'\s+and o\.name like \(select auth\.uid\(\)\)::text \|\| '\/%'/
    );
    expect(fn?.body).not.toContain("message_attachments");
    const sql = withoutComments(read(fn!.file));
    expect(sql).toMatch(/security invoker/i);
    expect(sql).toMatch(/^revoke execute on function public\.attachment_bytes_used\(\) from public, anon;$/im);
  });

  // #378: name, type and path of a project file are written by the browser.
  it("begrenzt die Textspalten von project_files wie der Code den Namen im Kontext", () => {
    const sql = withoutComments(read("0064_project_file_text_limits.sql"));
    expect(sql).toContain(`check (char_length(name) between 1 and ${FILE_NAME_CAP})`);
    expect(sql).toContain("check (char_length(mime) <= 255)");
    expect(sql).toContain("check (char_length(storage_path) <= 1024)");
  });

  it("fuehrt keine Ausnahme, die es nicht mehr braucht", () => {
    const stale = [
      ...Object.keys(EXEMPT_SEARCH_PATH).filter((file) => {
        const sql = withoutComments(read(file));
        return !/create or replace function/i.test(sql) || /set search_path/i.test(sql);
      }),
      ...Object.keys(EXEMPT_GRANT).filter((file) => {
        const sql = withoutComments(read(file));
        return !/^create table/im.test(sql) || /^grant /im.test(sql);
      }),
    ];
    expect(stale, `Ueberfluessige Ausnahmen: ${stale.join(", ")}`).toEqual([]);
  });
});
