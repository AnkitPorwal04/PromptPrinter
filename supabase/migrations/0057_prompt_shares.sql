-- PromptPrinter — share a saved prompt by link
--
-- On request a saved prompt gets a random token; the public page /shared/<token> then shows the prompt and its title, nothing
-- about the person behind it. Revoking deletes the row, the link then leads nowhere. If someone deletes the prompt or the account, the share goes with it.
--
--   token       32 characters base64url from 24 random bytes (server/prompt-share.ts), not guessable
--   prompt_id   at most one share per prompt
--   user_id     Owner. The composite foreign key (prompt_id, user_id) to saved_prompts (id, user_id) enforces in the database that only the owner of a prompt can share it.
--
-- Rights: writing only the server (service role) through /api/prompts/<id>/share, after checking the session, with a rate limit.
-- The person reads their own shares (policy below). `anon` gets nothing: the public page reads server-side, only by the token, only shared rows.
--
-- Undo:
--   drop table if exists public.prompt_shares;
--   alter table public.saved_prompts drop constraint if exists saved_prompts_id_user_key;
--
-- Repeatable: every step checks whether it already ran.

-- Target of the composite foreign key. id is already unique, so the pair is too; the index is the price.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.saved_prompts'::regclass and conname = 'saved_prompts_id_user_key'
  ) then
    alter table public.saved_prompts add constraint saved_prompts_id_user_key unique (id, user_id);
  end if;
end
$$;

create table if not exists public.prompt_shares (
  token text primary key,
  prompt_id uuid not null unique,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint prompt_shares_token_format check (token ~ '^[A-Za-z0-9_-]{32}$'),
  constraint prompt_shares_prompt_owner_fkey foreign key (prompt_id, user_id)
    references public.saved_prompts (id, user_id) on delete cascade
);

create index if not exists prompt_shares_user_idx on public.prompt_shares (user_id);

alter table public.prompt_shares enable row level security;

drop policy if exists prompt_shares_owner_select on public.prompt_shares;
create policy prompt_shares_owner_select on public.prompt_shares
  for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.prompt_shares from anon, authenticated;
grant select on public.prompt_shares to authenticated;
