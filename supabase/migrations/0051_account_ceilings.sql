-- PromptPrinter — per-account limits and owner check in the database
-- Run AFTER 0050_cli_device_requests.sql. No code needs this migration, and it needs no code.
--
-- The browser holds a user JWT, the anon key is public: the tables are reachable directly through PostgREST and storage, past
-- the API routes and their rate limit. What should hold everywhere must therefore stand here. The routes keep their friendly refusal, they only answer earlier.
--
-- LIMITS (reasoning and calculation: docs/SETUP.md, "Limits per account"; the same numbers in src/shared/lib/plans.ts,
-- tests/guards/account-ceilings.test.ts keeps both together):
--
--   projects        3 on the Free plan, without limit for Pro and admin (PLAN_LIMITS)
--   conversations   10,000 rows
--   messages        50,000 rows, 50 MiB
--   saved_prompts   5,000 rows, 20 MiB
--   project_files   500 rows
--   Bucket project-files  500 objects, 100 MiB
--
-- WHY ROWS AND BYTES: a message may have 40,000 characters, a saved prompt 200 kB. Rows alone would let a single account fill the
-- whole database. The bytes are counted by pg_column_size: what is really occupied (after compression), and it doesn't read the out-of-line values.
--
-- EXISTING ACCOUNTS lose nothing: the triggers run only on insert. Whoever lies above a limit keeps everything, can change and
-- delete, and may create again only once below it.
--
-- WHY AFTER THE STATEMENT AND NOT PER ROW: a statement with many rows counts once instead of once per row, and the policy has
-- already checked the rows. So the lock takes only the account the rows really belong to, never a foreign one.
--
-- WHY THE LOCK: counting and inserting are otherwise two steps, and parallel requests would get through together.
-- pg_advisory_xact_lock queues an account's inserts until commit, the count afterwards is a statement of its own and sees what the others already wrote.
--
-- security invoker like 0022 and 0045: the functions run as the caller, RLS additionally limits them to own rows. Through the service-role client the same limits apply.

-- ─── Counting per account ──────────────────────────────────────────────────
-- The trigger counts on every insert. Only a partial index for answers existed.
create index if not exists messages_user_idx on public.messages (user_id);

-- ─── The plan's project limit ──────────────────────────────────────────────
-- An unknown plan counts as Free, like toPlanKey() in src/shared/lib/plans.ts.
create or replace function public.enforce_project_cap()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  account uuid;
  account_plan text;
  account_is_admin boolean;
begin
  for account in select distinct user_id from new_rows order by user_id loop
    perform pg_advisory_xact_lock(hashtextextended('projects:' || account::text, 0));

    select plan, is_admin into account_plan, account_is_admin
    from public.profiles
    where id = account;

    if account_plan is distinct from 'pro' and not coalesce(account_is_admin, false) then
      if (select count(*) from public.projects where user_id = account) > 3 then
        raise exception 'Projekt-Limit des Plans erreicht (3)';
      end if;
    end if;
  end loop;

  return null;
end;
$$;

drop trigger if exists projects_plan_cap on public.projects;
create trigger projects_plan_cap after insert on public.projects
  referencing new table as new_rows
  for each statement execute function public.enforce_project_cap();

-- Runs only from the trigger, must never be callable via RPC (like 0022).
revoke execute on function public.enforce_project_cap() from public, anon, authenticated;

-- ─── Per-account ceilings ──────────────────────────────────────────────────
-- Arguments of the trigger: at most so many rows, optionally the column whose size counts, and at most so many bytes. Table and column name come only from the trigger definitions below.
create or replace function public.enforce_account_ceiling()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  max_rows bigint := tg_argv[0]::bigint;
  size_column text := tg_argv[1];
  max_bytes bigint := tg_argv[2]::bigint;
  account uuid;
  used_rows bigint;
  used_bytes bigint;
begin
  for account in select distinct user_id from new_rows order by user_id loop
    perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || account::text, 0));

    execute format(
      'select count(*), coalesce(sum(pg_column_size(%s)), 0) from public.%I where user_id = $1',
      coalesce(quote_ident(size_column), 'null::int'),
      tg_table_name
    )
    into used_rows, used_bytes
    using account;

    if used_rows > max_rows then
      raise exception 'Obergrenze des Kontos erreicht: % (% Zeilen)', tg_table_name, max_rows;
    end if;

    if used_bytes > max_bytes then
      raise exception 'Obergrenze des Kontos erreicht: % (% Bytes)', tg_table_name, max_bytes;
    end if;
  end loop;

  return null;
end;
$$;

revoke execute on function public.enforce_account_ceiling() from public, anon, authenticated;

drop trigger if exists conversations_account_ceiling on public.conversations;
create trigger conversations_account_ceiling after insert on public.conversations
  referencing new table as new_rows
  for each statement execute function public.enforce_account_ceiling('10000');

drop trigger if exists messages_account_ceiling on public.messages;
create trigger messages_account_ceiling after insert on public.messages
  referencing new table as new_rows
  for each statement execute function public.enforce_account_ceiling('50000', 'content', '52428800');

drop trigger if exists saved_prompts_account_ceiling on public.saved_prompts;
create trigger saved_prompts_account_ceiling after insert on public.saved_prompts
  referencing new table as new_rows
  for each statement execute function public.enforce_account_ceiling('5000', 'outputs', '20971520');

drop trigger if exists project_files_account_ceiling on public.project_files;
create trigger project_files_account_ceiling after insert on public.project_files
  referencing new table as new_rows
  for each statement execute function public.enforce_account_ceiling('500');

-- ─── Budget in storage ─────────────────────────────────────────────────────
-- The limit sits on the bucket and not on project_files: an uploaded object needs no row, and it survives deleting its project.
-- Create, 20 objects, delete, start over would otherwise run past every per-project limit. Everything in the account's folder is counted.
--
-- The size is known only after uploading, so the policy checks what already lies there: an upload can exceed the limit by one
-- object (2 MiB) at most, parallel uploads by one each. The rest of the policy is unchanged, including the qualifying of
-- objects.name (`name` alone binds to projects.name in the subqueries).
drop policy if exists project_files_owner_insert on storage.objects;
create policy project_files_owner_insert on storage.objects
  for insert with check (
    bucket_id = 'project-files'
    and (storage.foldername(objects.name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.projects p
      where p.id::text = (storage.foldername(objects.name))[2]
        and p.user_id = (select auth.uid())
    )
    and (
      select count(*)
      from storage.objects o
      where o.bucket_id = 'project-files'
        and o.name like (select auth.uid())::text || '/' || (storage.foldername(objects.name))[2] || '/%'
    ) < 20
    and (
      select count(*) < 500 and coalesce(sum((o.metadata->>'size')::bigint), 0) < 104857600
      from storage.objects o
      where o.bucket_id = 'project-files'
        and o.name like (select auth.uid())::text || '/%'
    )
  );

-- ─── Owner of the parent row ───────────────────────────────────────────────
-- Check foreign keys without RLS: without these conditions an own row would point to a foreign project or chat, and deleting
-- there would take it along. The same check as saved_prompts_owner_insert. The columns are qualified so they don't bind to the subquery.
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
  );

drop policy if exists messages_owner_insert on public.messages;
create policy messages_owner_insert on public.messages
  for insert with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = messages.conversation_id and c.user_id = (select auth.uid())
    )
  );

drop policy if exists project_files_owner on public.project_files;
create policy project_files_owner on public.project_files
  for all using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.projects p
      where p.id = project_files.project_id and p.user_id = (select auth.uid())
    )
  );
