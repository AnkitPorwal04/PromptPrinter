import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/shared/supabase/database.types";
import type { createClient } from "@/server/supabase/server";
import type { CliSessionRow } from "@/server/cli-login/sessions";
import { captureError } from "@/shared/lib/observability";
import { zaiConsentOf } from "@/server/consent";

// The account's data export: everything that belongs to a user, as one JSON file for self-service. A right that can only
// be exercised by mail is hardly ever used, and the operator would have to export by hand every time.
//
// ─── What is in, what is not ──────────────────────────────────────────────
// In: account, projects, project memory, chats with messages, saved prompts with history and share links, names and types
// of uploaded files, provider entries of the own API keys, signed-in terminals.
// NOT in, on purpose:
//   - API keys and secrets, neither in clear text nor encrypted: the export should be safe to move from the downloads
//     folder into a mail. For the same reason the link code of a share (whoever has it reads the prompt) and the id of a
//     terminal session are missing.
//   - The contents of uploaded files (project files, chat attachments, images). They live in storage, not in the database;
//     an export that embedded them would become a 100 MB download. The file carries name, type and size; the user has the
//     originals.
//   - Operational internals: admin flag, customer numbers and portal links of the payment provider, counters, rate limits,
//     logs. Which table with user_id is missing and why is in EXPORT_EXCLUDED_TABLES, and
//     tests/guards/account-export-coverage.test.ts compares that with the tables in database.types.ts: a new table stands
//     out instead of silently missing.
//
// ─── How it is secured ────────────────────────────────────────────────────
// 1. Everything runs with the signed-in user's client (RLS) AND an explicit `.eq("user_id", …)`. No service-role access:
//    the export cannot see more than the user may see. The one exception is the terminals: cli_sessions is only read by
//    the server (migration 0054), so the route fetches them through the same function as the settings
//    (server/cli-login/sessions.ts) and passes them in, with the id from the verified session.
// 2. Every section has a fixed allow-list of columns and an equally fixed mapping to field names. There is no `select *`
//    and no passing through of unknown fields: if a migration adds a sensitive column, it does not silently land in the export.
// 3. Streamed, not built in memory: an account with thousands of messages would otherwise exceed the function's response
//    size (Vercel only accepts non-streamed responses up to 4.5 MB).

type UserClient = NonNullable<Awaited<ReturnType<typeof createClient>>>;
type Row = Record<string, unknown>;
type TableName = keyof Database["public"]["Tables"];

export const EXPORT_VERSION = 1;
/** PostgREST caps a response at 1000 rows (max-rows), hence paging. */
export const EXPORT_PAGE_SIZE = 1000;

type Section = {
  /** Key in the JSON file. */
  key: string;
  table: TableName;
  /** Allow-list of columns, exactly these and never `*`. */
  columns: string;
  /** Fixed total order, otherwise pages shift between two queries. */
  orderBy: [string, string?];
  map: (row: Row) => Row;
};

export const EXPORT_SECTIONS: readonly Section[] = [
  {
    key: "projects",
    table: "projects",
    columns:
      "id, name, audience, idea, tools, type, instructions, context, is_favorite, created_at, updated_at",
    orderBy: ["created_at", "id"],
    map: (r) => ({
      id: r.id,
      name: r.name,
      audience: r.audience,
      idea: r.idea,
      tools: r.tools,
      type: r.type,
      instructions: r.instructions,
      context: r.context,
      isFavorite: r.is_favorite,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }),
  },
  {
    key: "projectFiles",
    table: "project_files",
    columns: "id, project_id, name, mime, size_bytes, created_at",
    orderBy: ["created_at", "id"],
    map: (r) => ({
      id: r.id,
      projectId: r.project_id,
      name: r.name,
      mime: r.mime,
      sizeBytes: r.size_bytes,
      createdAt: r.created_at,
    }),
  },
  {
    key: "projectMemories",
    table: "project_brains",
    columns: "project_id, status, facts, repo_url, repo_ref, analyzed_at, created_at, updated_at",
    orderBy: ["project_id"],
    map: (r) => ({
      projectId: r.project_id,
      status: r.status,
      facts: r.facts,
      repoUrl: r.repo_url,
      repoRef: r.repo_ref,
      analyzedAt: r.analyzed_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }),
  },
  {
    key: "conversations",
    table: "conversations",
    columns: "id, title, project_id, source_prompt_id, created_at, updated_at",
    orderBy: ["created_at", "id"],
    map: (r) => ({
      id: r.id,
      title: r.title,
      projectId: r.project_id,
      sourcePromptId: r.source_prompt_id,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }),
  },
  {
    key: "messages",
    table: "messages",
    columns: "id, conversation_id, role, content, created_at",
    orderBy: ["created_at", "id"],
    map: (r) => ({
      id: r.id,
      conversationId: r.conversation_id,
      role: r.role,
      content: r.content,
      createdAt: r.created_at,
    }),
  },
  {
    key: "messageAttachments",
    table: "message_attachments",
    columns: "id, message_id, conversation_id, name, kind, media_type, size_bytes, created_at",
    orderBy: ["created_at", "id"],
    // Deliberately without storage_path: an internal storage path does not help the user and only reveals how the bucket is laid out.
    map: (r) => ({
      id: r.id,
      messageId: r.message_id,
      conversationId: r.conversation_id,
      name: r.name,
      kind: r.kind,
      mediaType: r.media_type,
      sizeBytes: r.size_bytes,
      createdAt: r.created_at,
    }),
  },
  {
    key: "savedPrompts",
    table: "saved_prompts",
    columns: "id, project_id, conversation_id, outputs, created_at",
    orderBy: ["created_at", "id"],
    map: (r) => ({
      id: r.id,
      projectId: r.project_id,
      conversationId: r.conversation_id,
      outputs: r.outputs,
      createdAt: r.created_at,
    }),
  },
  {
    // The history of every saved prompt (migration 0061), the whole text per version.
    key: "savedPromptVersions",
    table: "saved_prompt_versions",
    columns: "prompt_id, version, content, created_at",
    orderBy: ["prompt_id", "version"],
    map: (r) => ({
      promptId: r.prompt_id,
      version: r.version,
      content: r.content,
      createdAt: r.created_at,
    }),
  },
  {
    // Which saved prompts are public at /shared/<token>, and since when. Without the token: it is the key to the link, and a
    // forwarded file would otherwise give the prompt away. The app shows the link at the prompt.
    key: "promptShares",
    table: "prompt_shares",
    columns: "prompt_id, created_at",
    orderBy: ["created_at", "prompt_id"],
    map: (r) => ({
      promptId: r.prompt_id,
      createdAt: r.created_at,
    }),
  },
  {
    key: "apiKeys",
    table: "user_api_keys",
    // encrypted_key is not in the list, and the user client may not read the column anyway (migration 0020). The entry only
    // says WHICH providers are stored.
    columns: "id, provider, label, base_url, model, is_active, created_at",
    orderBy: ["created_at", "id"],
    map: (r) => ({
      provider: r.provider,
      label: r.label,
      baseUrl: r.base_url,
      model: r.model,
      isActive: r.is_active,
      createdAt: r.created_at,
    }),
  },
];

/**
 * The signed-in terminals (table cli_sessions). The route reads them via listCliSessions, the same list the settings show;
 * here they are only mapped, without the session id. Signed-out and expired terminals are not in it: the entry disappears
 * with the session.
 */
export const TERMINAL_SESSIONS_SECTION = {
  key: "terminalSessions",
  table: "cli_sessions",
  map: (row: CliSessionRow): Row => ({
    clientName: row.clientName,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    expiresAt: row.expiresAt,
  }),
} as const satisfies { key: string; table: TableName; map: (row: CliSessionRow) => Row };

/**
 * The tables with user_id that the export leaves out on purpose, each with a reason. Every other one is a section of the
 * export; tests/guards/account-export-coverage.test.ts keeps both complete against database.types.ts.
 */
export const EXPORT_EXCLUDED_TABLES: Readonly<Partial<Record<TableName, string>>> = {
  billing_events: "Was der frühere Zahlungsanbieter per Webhook gemeldet hat: ein Protokoll des Betriebs.",
  cli_device_requests:
    "Anmeldeanfragen von Terminals: sie leben höchstens einen Tag über ihren Ablauf hinaus und tragen den Hash des Gerätecodes.",
  mfa_recovery_codes: "Die Wiederherstellungscodes des zweiten Faktors: ein Geheimnis, auch als Hash.",
  security_events:
    "Das Sicherheitsprotokoll (Datenschutz, Ziffer 2): ein Protokoll des Betriebs, nur mit der Kennung des Kontos.",
};

type AuthUser = { id: string; email?: string | null; created_at?: string | null; app_metadata?: unknown };

/** The profile columns the export reads. One place for route and test. */
export const PROFILE_COLUMNS =
  "display_name, about_me, plan, settings, is_admin, created_at, subscription_status, subscription_renews_at, subscription_ends_at";

/**
 * The account section. An allow-list here too, no pass-through: not included are `is_admin`, the customer number, the
 * subscription id and the payment provider's portal link. `plan` and `subscription` show what is in `profiles`: the
 * columns stay in the database even though the code no longer reads the plan (shared/lib/plans.ts), and an export shows
 * what is stored.
 */
export function buildAccountSection(user: AuthUser, profile: Row | null): Row {
  return {
    id: user.id,
    email: user.email ?? null,
    createdAt: user.created_at ?? null,
    displayName: profile?.display_name ?? null,
    // What Finn should know about the person (settings, "About me"), empty without details.
    aboutMe: profile?.about_me ?? "",
    plan: profile?.plan ?? "free",
    subscription: {
      status: profile?.subscription_status ?? null,
      renewsAt: profile?.subscription_renews_at ?? null,
      endsAt: profile?.subscription_ends_at ?? null,
    },
    settings: profile?.settings ?? {},
    // Consent to the transfer to Z.ai (time and version of the notice), so the export also shows the evidence we hold about
    // you. Nothing else from app_metadata: the auth layer may keep operational data there.
    consents: { zaiTransfer: zaiConsentOf(user.app_metadata) },
  };
}

export function exportFilename(now: Date): string {
  return `promptprinter-export-${now.toISOString().slice(0, 10)}.json`;
}

async function* rowsOf(
  supabase: UserClient,
  userId: string,
  section: Section,
  pageSize: number
): AsyncGenerator<Row> {
  const [first, second] = section.orderBy;
  // Table, columns and order are data here (SECTIONS); the type checker cannot resolve a query over a union of tables. The
  // table name is checked via Section.table.
  const untyped = supabase as unknown as SupabaseClient;
  for (let from = 0; ; from += pageSize) {
    const base = untyped
      .from(section.table)
      .select(section.columns)
      .eq("user_id", userId)
      .order(first, { ascending: true });
    const ordered = second ? base.order(second, { ascending: true }) : base;
    const { data, error } = await ordered.range(from, from + pageSize - 1);
    if (error) throw new Error(`${section.table}: ${error.message}`);
    const page = (data ?? []) as unknown as Row[];
    for (const row of page) yield section.map(row);
    if (page.length < pageSize) return;
  }
}

/** A section as a JSON array, one line per entry. */
async function* arrayChunks(key: string, rows: AsyncIterable<Row> | Iterable<Row>): AsyncGenerator<string> {
  yield `,\n${JSON.stringify(key)}:[`;
  let first = true;
  for await (const row of rows) {
    yield `${first ? "\n" : ",\n"}${JSON.stringify(row)}`;
    first = false;
  }
  yield first ? "]" : "\n]";
}

async function* exportChunks(options: ExportOptions): AsyncGenerator<string> {
  const { supabase, userId, account, note, terminalSessions, now = new Date(), pageSize = EXPORT_PAGE_SIZE } = options;

  yield `{"exportVersion":${EXPORT_VERSION},"exportedAt":${JSON.stringify(now.toISOString())},`;
  yield `\n"note":${JSON.stringify(note)},\n"account":${JSON.stringify(account)}`;

  for (const section of EXPORT_SECTIONS) {
    yield* arrayChunks(section.key, rowsOf(supabase, userId, section, pageSize));
  }
  yield* arrayChunks(TERMINAL_SESSIONS_SECTION.key, terminalSessions.map(TERMINAL_SESSIONS_SECTION.map));

  yield "\n}\n";
}

export type ExportOptions = {
  /** The signed-in user's client (RLS), never the service-role client. */
  supabase: UserClient;
  userId: string;
  account: Row;
  /** This account's terminals, as listCliSessions returns them (only the server reads the table). */
  terminalSessions: readonly CliSessionRow[];
  /** The explanatory sentence in the file, in the app's language. */
  note: string;
  now?: Date;
  pageSize?: number;
};

/**
 * The file as a byte stream. If a query fails midway, the stream ends with an error instead of cleanly: the browser reports
 * the download as failed instead of saving a truncated, silently invalid file as complete.
 */
export function accountExportStream(options: ExportOptions): ReadableStream<Uint8Array> {
  const iterator = exportChunks(options);
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await iterator.next();
        if (done) controller.close();
        else controller.enqueue(encoder.encode(value));
      } catch (error) {
        captureError("account.export_failed", error, { userId: options.userId });
        controller.error(error);
      }
    },
    async cancel() {
      await iterator.return(undefined);
    },
  });
}
