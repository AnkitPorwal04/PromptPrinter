-- PromptPrinter — versions of saved prompts
-- Run AFTER 0060_byok_writes_server_only.sql. No running code reads the new columns or the new table; the code that uses them
-- comes only once this migration lies on production.
--
-- CURRENT VERSION AND HISTORY: saved_prompts.outputs stays the current version. Everything that reads a saved prompt (list,
-- sharing, export for developers, api/cli/prompts for CLI and MCP) runs unchanged. The history stands in saved_prompt_versions,
-- one complete snapshot of the text (outputs->>'prompt') per version, no diff.
--
-- WHO WRITES: only the database. A trigger appends a version after every insert of a prompt and after every change of its text;
-- renaming (only outputs.title) and an update with the same text create none. So there is no way to change the text without a
-- version, and nobody forges a version: authenticated and service_role may only read the table, only the trigger can write
-- (security definer, owner of the table). Restoring writes the old text back as the current version, the trigger creates it as
-- the newest version. A version disappears only with its prompt or the account (foreign key).
--
-- NUMBER: the prompt's highest number plus one. An update locks the row in saved_prompts until commit; a second update of the
-- same prompt waits and then counts with a fresh snapshot. unique (prompt_id, version) catches the rest.
--
-- LIMIT PER ACCOUNT: 20,000 versions and 40 MiB, counted by enforce_account_ceiling from 0051 (rows and pg_column_size). No
-- limit per prompt, nothing is deleted. If a change breaks the limit, the whole change of the prompt fails (P0001), the text
-- stays at the old one. The same numbers in ACCOUNT_CEILINGS (src/shared/lib/plans.ts), tests/guards/account-ceilings.test.ts keeps both equal.
--
-- CHAT ON THE PROMPT, ORIGIN ON THE CHAT: saved_prompts.conversation_id is the chat saved from; conversations.source_prompt_id
-- the prompt a chat arose from with "Use as starting point". Saving recognises from this that it can be a new version. Both
-- columns check the parent row's owner in the policy like 0051: a foreign key checks without RLS, otherwise an own row would
-- point to a foreign chat or prompt. The update policy of saved_prompts checks too, because the local stack lets authenticated
-- change the whole table (Supabase default rights), not only outputs like the column right from 0026.
--
-- DELETING: a deleted chat empties saved_prompts.conversation_id, a deleted prompt conversations.source_prompt_id (on delete set
-- null). Emptying by the database is no activity in the chat: conversations_updated_at doesn't reset updated_at then, otherwise all chats of a deleted prompt would jump to the top of the list.
--
-- EXISTING DATA: every existing prompt gets version 1 with its current text and its created_at, otherwise an old prompt would have no start in the history.
--
-- Undo (the policies then stand as in 0035, 0049 and 0051):
--   drop trigger if exists saved_prompts_version_log_insert on public.saved_prompts;
--   drop trigger if exists saved_prompts_version_log_update on public.saved_prompts;
--   drop function if exists public.log_saved_prompt_versions();
--   drop table if exists public.saved_prompt_versions;
--   alter table public.conversations drop column if exists source_prompt_id;
--   alter table public.saved_prompts drop column if exists conversation_id;
--   re-create conversations_updated_at without the when condition (0009).
--
-- Repeatable: columns, table and indexes with if not exists, policies and triggers are removed beforehand, the existing data is inserted only for prompts without a version.

-- ─── Chat on the prompt, origin on the chat ────────────────────────────────
alter table public.saved_prompts
  add column if not exists conversation_id uuid references public.conversations (id) on delete set null;

alter table public.conversations
  add column if not exists source_prompt_id uuid references public.saved_prompts (id) on delete set null;

-- For emptying on delete and for finding the prompt last saved in the chat. Most rows have no value, so only those with one.
create index if not exists saved_prompts_conversation_idx
  on public.saved_prompts (conversation_id) where conversation_id is not null;

create index if not exists conversations_source_prompt_idx
  on public.conversations (source_prompt_id) where source_prompt_id is not null;

-- ─── Owner of the parent row ───────────────────────────────────────────────
-- Project check as 0035, chat check new. The columns are qualified so they don't bind to the subquery.
drop policy if exists saved_prompts_owner_insert on public.saved_prompts;
create policy saved_prompts_owner_insert on public.saved_prompts
  for insert with check (
    (select auth.uid()) = user_id
    and (
      saved_prompts.project_id is null
      or exists (
        select 1 from public.projects p
        where p.id = saved_prompts.project_id and p.user_id = (select auth.uid())
      )
    )
    and (
      saved_prompts.conversation_id is null
      or exists (
        select 1 from public.conversations c
        where c.id = saved_prompts.conversation_id and c.user_id = (select auth.uid())
      )
    )
  );

drop policy if exists saved_prompts_owner_update on public.saved_prompts;
create policy saved_prompts_owner_update on public.saved_prompts
  for update using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (
      saved_prompts.conversation_id is null
      or exists (
        select 1 from public.conversations c
        where c.id = saved_prompts.conversation_id and c.user_id = (select auth.uid())
      )
    )
  );

drop policy if exists conversations_owner on public.conversations;
create policy conversations_owner on public.conversations
  for all using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (
      conversations.project_id is null
      or exists (
        select 1 from public.projects p
        where p.id = conversations.project_id and p.user_id = (select auth.uid())
      )
    )
    and (
      conversations.source_prompt_id is null
      or exists (
        select 1 from public.saved_prompts sp
        where sp.id = conversations.source_prompt_id and sp.user_id = (select auth.uid())
      )
    )
  );

-- ─── updated_at only on activity in the chat ───────────────────────────────
drop trigger if exists conversations_updated_at on public.conversations;
create trigger conversations_updated_at before update on public.conversations
  for each row
  when (old.source_prompt_id is not distinct from new.source_prompt_id)
  execute function public.set_updated_at();

-- ─── History ───────────────────────────────────────────────────────────────
-- Size as outputs (0021). The composite foreign key (target saved_prompts_id_user_key from 0057) enforces that a version belongs to the same account as its prompt.
create table if not exists public.saved_prompt_versions (
  id uuid primary key default gen_random_uuid(),
  prompt_id uuid not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  version int not null,
  content text not null,
  created_at timestamptz not null default now(),
  constraint saved_prompt_versions_version_positive check (version >= 1),
  constraint saved_prompt_versions_content_len check (pg_column_size(content) <= 200000),
  constraint saved_prompt_versions_prompt_version_key unique (prompt_id, version),
  constraint saved_prompt_versions_prompt_owner_fkey foreign key (prompt_id, user_id)
    references public.saved_prompts (id, user_id) on delete cascade
);

-- For the per-account limit and the account's export. A prompt's versions are found by the unique index above.
create index if not exists saved_prompt_versions_user_idx on public.saved_prompt_versions (user_id);

alter table public.saved_prompt_versions enable row level security;

drop policy if exists saved_prompt_versions_owner_select on public.saved_prompt_versions;
create policy saved_prompt_versions_owner_select on public.saved_prompt_versions
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- Read only, for all roles except the owner: anon nothing, authenticated their own rows (policy above), service_role everything for reading (account export). No insert, update or delete, not even for the server.
revoke all on public.saved_prompt_versions from anon, authenticated, service_role;
grant select on public.saved_prompt_versions to authenticated, service_role;

-- ─── Creating versions ─────────────────────────────────────────────────────
-- One trigger per statement: a statement with many rows writes its versions in one insert, the limit counts once. security
-- definer, because otherwise nobody could write; search_path empty like every function since 0003.
--
-- EXECUTE instead of a fixed query: plpgsql keeps the plan of a fixed query per connection, planned on the first call. If the
-- transition tables had one row there, the kept plan later joins 5,000 changed rows row by row, and the search for the highest
-- number runs over the whole table if it was small when planning (measured: an update over 5,000 prompts after an update over
-- one took 2.5 s instead of 0.35 s). EXECUTE plans every time with the real numbers.
create or replace function public.log_saved_prompt_versions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    execute $sql$
      insert into public.saved_prompt_versions (prompt_id, user_id, version, content)
      select
        n.id,
        n.user_id,
        coalesce((select max(v.version) from public.saved_prompt_versions v where v.prompt_id = n.id), 0) + 1,
        coalesce(n.outputs->>'prompt', '')
      from new_rows n
    $sql$;
  else
    execute $sql$
      insert into public.saved_prompt_versions (prompt_id, user_id, version, content)
      select
        n.id,
        n.user_id,
        coalesce((select max(v.version) from public.saved_prompt_versions v where v.prompt_id = n.id), 0) + 1,
        coalesce(n.outputs->>'prompt', '')
      from new_rows n
      join old_rows o on o.id = n.id
      where n.outputs->>'prompt' is distinct from o.outputs->>'prompt'
    $sql$;
  end if;

  return null;
end;
$$;

-- Runs only from the triggers, must never be callable via RPC (like 0051).
revoke execute on function public.log_saved_prompt_versions() from public, anon, authenticated;

-- Transition tables take only one event per trigger and no column list, so two triggers, and the one for the update finds the
-- changed texts itself. The name sorts after saved_prompts_account_ceiling*: Postgres calls triggers of the same kind
-- alphabetically, so the prompts' limit is checked before the history.
drop trigger if exists saved_prompts_version_log_insert on public.saved_prompts;
create trigger saved_prompts_version_log_insert after insert on public.saved_prompts
  referencing new table as new_rows
  for each statement execute function public.log_saved_prompt_versions();

drop trigger if exists saved_prompts_version_log_update on public.saved_prompts;
create trigger saved_prompts_version_log_update after update on public.saved_prompts
  referencing old table as old_rows new table as new_rows
  for each statement execute function public.log_saved_prompt_versions();

-- ─── Existing data ─────────────────────────────────────────────────────────
-- After the triggers: a prompt that arises meanwhile already has its version and is skipped. Before the limit: existing accounts lose nothing (like 0051).
insert into public.saved_prompt_versions (prompt_id, user_id, version, content, created_at)
select p.id, p.user_id, 1, coalesce(p.outputs->>'prompt', ''), p.created_at
from public.saved_prompts p
where not exists (select 1 from public.saved_prompt_versions v where v.prompt_id = p.id);

-- ─── Limit per account ─────────────────────────────────────────────────────
drop trigger if exists saved_prompt_versions_account_ceiling on public.saved_prompt_versions;
create trigger saved_prompt_versions_account_ceiling after insert on public.saved_prompt_versions
  referencing new table as new_rows
  for each statement execute function public.enforce_account_ceiling('20000', 'content', '41943040');
