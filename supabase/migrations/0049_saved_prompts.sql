-- PromptPrinter — data model of the saved prompts
-- Run AFTER 0048_drop_avatar_upload_remnants.sql.
--
-- The table `generations` comes from the generation pipeline, which is removed. It now holds only saved prompts (one row per
-- click on "Save prompt", `outputs = { prompt, title }`). The name says something other than the content. Four columns (model,
-- latency_ms, tokens_in, tokens_out), the column `projects.status` and the plan `team` are left over from the old pipeline.
--
-- Read in production beforehand: `generations` 3 rows; `model`, `latency_ms`, `tokens_in`, `tokens_out` NULL everywhere and read
-- nowhere in code; `projects.status` 'ready' in both rows and read nowhere; `profiles.plan` only 'free' (6 accounts), no 'team'.
-- No view, no trigger and no foreign policy hangs on the table; the only function that names it is project_summaries() (re-created below).
--
-- Undo: `alter table public.saved_prompts rename to generations` restores the name (policies, indexes, foreign keys were
-- called `generations_…` before); the deleted columns were empty; `projects.status` is back with `add column status text not null default 'ready'`.
--
-- Repeatable: every step checks whether it already ran.

-- 1. Rename the table. Policies, indexes, foreign keys and column rights follow it, the loops carry their names along (`generations_…` becomes `saved_prompts_…`).
do $$
declare
  r record;
begin
  if to_regclass('public.generations') is not null then
    alter table public.generations rename to saved_prompts;
  end if;

  for r in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'saved_prompts' and policyname like 'generations\_%'
  loop
    execute format(
      'alter policy %I on public.saved_prompts rename to %I',
      r.policyname, replace(r.policyname, 'generations_', 'saved_prompts_')
    );
  end loop;

  -- The primary key takes its index along.
  for r in
    select conname from pg_constraint
    where conrelid = 'public.saved_prompts'::regclass and conname like 'generations\_%'
  loop
    execute format(
      'alter table public.saved_prompts rename constraint %I to %I',
      r.conname, replace(r.conname, 'generations_', 'saved_prompts_')
    );
  end loop;

  for r in
    select indexname from pg_indexes
    where schemaname = 'public' and tablename = 'saved_prompts' and indexname like 'generations\_%'
  loop
    execute format(
      'alter index public.%I rename to %I',
      r.indexname, replace(r.indexname, 'generations_', 'saved_prompts_')
    );
  end loop;
end
$$;

-- 2. Columns of the old pipeline (all empty, see above). Their column rights go with them.
alter table public.saved_prompts
  drop column if exists model,
  drop column if exists latency_ms,
  drop column if exists tokens_in,
  drop column if exists tokens_out;

-- 3. `projects.status` knew the pipeline's draft/generating/ready/error and stands fixed at 'ready'.
alter table public.projects drop constraint if exists projects_status_check;
alter table public.projects drop column if exists status;

-- 4. The plan `team` never existed for sale.
alter table public.profiles drop constraint if exists profiles_plan_check;
alter table public.profiles add constraint profiles_plan_check check (plan in ('free', 'pro'));

-- 5. project_summaries() counted from `generations`. A SQL function body is resolved only at call time, so after the rename it
--    would be broken. The columns stay as in 0023, so `create or replace` suffices.
create or replace function public.project_summaries()
returns table (
  project_id uuid,
  chat_count int,
  saved_count int
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    p.id as project_id,
    coalesce(c.chat_count, 0) as chat_count,
    coalesce(s.saved_count, 0) as saved_count
  from public.projects p
  left join lateral (
    select count(*)::int as chat_count
    from public.conversations
    where conversations.project_id = p.id
  ) c on true
  left join lateral (
    select count(*)::int as saved_count
    from public.saved_prompts
    where saved_prompts.project_id = p.id
  ) s on true
  where p.user_id = auth.uid();
$$;

-- Like 0032: PUBLIC (and thus anon) doesn't get EXECUTE, authenticated does.
revoke execute on function public.project_summaries() from public;
grant execute on function public.project_summaries() to authenticated;
