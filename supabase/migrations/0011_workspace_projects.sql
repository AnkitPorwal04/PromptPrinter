-- PromptPrinter — Workspace v1 (REDESIGN.md, Phase 3)
-- Run AFTER 0010_conversation_project_link.sql.
--
-- A project is a container (instructions + structure + n chats + results), not a frozen generation result. That needs two things:
--   1. A living briefing: `instructions` (free text) and `context` (jsonb, structured fields such as
--      frontend/backend/language/database/target).
--   2. Empty projects must be allowed to exist: the old generation inputs (audience, idea, tools) become nullable. Existing data
--      keeps its values — only the NOT NULL constraint goes.
--
-- No new grant needed: 0002 gives authenticated table-level select/insert/update/delete on projects; the owner RLS policy
-- (FOR ALL) from 0001 covers the new columns too. `type`/`status` stay unchanged — `type` is only an internal legacy value, not a product concept.

alter table public.projects
  add column if not exists instructions text,
  add column if not exists context jsonb not null default '{}'::jsonb;

alter table public.projects alter column audience drop not null;
alter table public.projects alter column idea drop not null;
alter table public.projects alter column tools drop not null;

-- Carry old projects over into the living structure: the four frozen bridge tools become structure fields (master → target).
-- jsonb_strip_nulls leaves out fields the respective pack never had (general has no frontend, for example). Touch only rows
-- without an existing structure — safe to re-run.
update public.projects
set context = jsonb_strip_nulls(
  jsonb_build_object(
    'frontend', tools ->> 'frontend',
    'backend',  tools ->> 'backend',
    'database', tools ->> 'database',
    'target',   coalesce(tools ->> 'target', tools ->> 'master')
  )
)
where context = '{}'::jsonb
  and tools is not null;
