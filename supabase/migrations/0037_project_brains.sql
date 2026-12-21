-- PromptPrinter — Project Brain (the project memory)
-- Run AFTER 0036_storage_rls_initplan.sql.
--
-- One row per project: what the analysis found out about the stack from its files and/or GitHub repo (framework, language,
-- architecture, database, design system, coding style, conventions). buildProjectContext injects that into EVERY chat of the
-- project from then on, so the user doesn't re-explain their stack in every prompt.
--
-- WHY A TABLE OF ITS OWN AND NOT projects.context:
-- `projects.context` is what the USER typed into the rail themselves. This is machine-derived. Mixed in one column you couldn't
-- tell afterwards what the user said and what a model guessed — and the order in the prompt hangs on exactly that distinction
-- (user input beats derivations, see project-context.ts). On top of that the brain has a lifecycle (status, error, staleness)
-- that a jsonb field on projects doesn't carry cleanly.
--
-- 1:1 with the project, so project_id is the primary key directly: a project has exactly one memory, and an upsert needs no extra unique index to enforce that.

create table if not exists public.project_brains (
  project_id uuid primary key references public.projects(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'idle'
    check (status in ('idle', 'analyzing', 'ready', 'failed')),
  -- The parsed facts (projectBrainFactsSchema in src/shared/lib/project-brain.ts). Size limit in the same form as 0021 set it for
  -- messages.content/generations.outputs: the route already validates against the Zod schema, this is the limit for the day someone else writes.
  facts jsonb not null default '{}'::jsonb
    check (pg_column_size(facts) <= 16384),
  -- The analysed repo URL, canonical as https://github.com/owner/repo (parseGithubRepoUrl rebuilds it, it is never taken raw).
  repo_url text check (repo_url is null or repo_url ~ '^https://github\.com/[^/]+/[^/]+$'),
  -- Commit SHA of the analysed state, so a later run can tell whether anything changed in the repo at all.
  repo_ref text check (repo_ref is null or length(repo_ref) <= 64),
  -- Which sources went into the run ([{kind, name, ...}]).
  sources jsonb not null default '[]'::jsonb
    check (pg_column_size(sources) <= 8192),
  -- Fingerprint of the same sources (sourceDigest()), the basis for "sources have changed, analyse again".
  source_digest text check (source_digest is null or length(source_digest) <= 64),
  model text check (model is null or length(model) <= 120),
  -- Stable error code, never raw provider text: the client translates it itself, the cause stands in the log.
  error_code text check (error_code is null or length(error_code) <= 64),
  analyzed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The context rail reads the brain per project (the primary key covers that), the account/cleanup path reads it per user.
create index if not exists project_brains_user_idx
  on public.project_brains(user_id);

-- ─── Row Level Security ────────────────────────────────────────────────────
alter table public.project_brains enable row level security;

-- `(select auth.uid())` instead of `auth.uid()`: the house standard since 0035, so the planner evaluates the call once per query instead of once per row.
drop policy if exists project_brains_owner on public.project_brains;
create policy project_brains_owner on public.project_brains
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ─── Privilege grants ──────────────────────────────────────────────────────
-- Deliberately ONLY select. Writing happens exclusively in /api/projects/[id]/brain, through the service-role client, after the
-- route has checked ownership itself. An insert/update grant for `authenticated` would mean a user could write their own
-- "analysed" brain from the browser console — not dangerous for others, but it makes the one value this table promises
-- unbelievable: that the facts come from the real sources and not from a claim. The same line as 0028: grant only the DML rights that actually come from the client.
grant select on public.project_brains to authenticated;

-- ─── updated_at ────────────────────────────────────────────────────────────
-- Carries the answer to "is the analysis still running, or did the status just get stuck?" (isAnalysisRunning,
-- src/shared/lib/project-brain.ts). The route sets updated_at itself on every write; the trigger is the safeguard against a later write path forgetting that and the spinner staying forever.
create or replace function public.touch_project_brain()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists project_brains_touch on public.project_brains;
create trigger project_brains_touch before update on public.project_brains
  for each row execute function public.touch_project_brain();

revoke execute on function public.touch_project_brain() from public, anon, authenticated;
