-- PromptPrinter — terminal sessions visible, revocable one by one, with a maximum age
--
-- Decision (docs/SETUP.md, "Terminal sign-in"): the terminal keeps a real Supabase session, there is no token type of its own.
-- To keep it controllable, this table records every issued session.
--
--   session_id    auth.sessions.id, the claim session_id in the JWT. The foreign key clears the entry away with the session: signing out in the terminal, signing out everywhere, deleting the account.
--   client_name   what the device called itself, up to 60 characters. Only displayed.
--   expires_at    Maximum age, set by the server on issue (CLI_SESSION_MAX_AGE_MS). Supabase Auth's time-box exists only on the Pro tier, and a check only in the app wouldn't help: refresh token and anon key suffice to extend a session directly at Supabase. So a job in the database ends every expired session, whoever uses it.
--   last_used_at  coarse, written at most every 15 minutes.
--
-- In addition three columns on cli_device_requests: from which address, roughly from where and with which program the request
-- came. The confirmation page shows them (RFC 8628, section 5.4: protection against planted codes). They live as briefly as the request: at most one day beyond its expiry.
--
-- Only the server (service role) reads and writes. end_cli_session ends only a registered session of the named account and
-- therefore can't hit a browser's session.
--
-- Undo:
--   select cron.unschedule('prune-cli-login');
--   drop function if exists public.prune_cli_login();
--   drop function if exists public.end_cli_session(uuid, uuid);
--   drop table if exists public.cli_sessions;
--   alter table public.cli_device_requests drop column if exists request_ip,
--     drop column if exists request_location, drop column if exists request_user_agent;
-- The code under src/app/api/cli/ then answers with 503, the chat rejects terminals, the rest of the app notices nothing.
--
-- Repeatable: every step checks whether it already ran.

alter table public.cli_device_requests
  add column if not exists request_ip text,
  add column if not exists request_location text,
  add column if not exists request_user_agent text;

alter table public.cli_device_requests drop constraint if exists cli_device_requests_request_context_len;
alter table public.cli_device_requests add constraint cli_device_requests_request_context_len check (
  coalesce(char_length(request_ip), 0) <= 64
  and coalesce(char_length(request_location), 0) <= 120
  and coalesce(char_length(request_user_agent), 0) <= 120
);

create table if not exists public.cli_sessions (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  client_name text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_used_at timestamptz not null default now(),
  constraint cli_sessions_client_name_len check (char_length(client_name) <= 60)
);

create index if not exists cli_sessions_user_idx on public.cli_sessions (user_id, created_at desc);
create index if not exists cli_sessions_expires_idx on public.cli_sessions (expires_at);

alter table public.cli_sessions enable row level security;

drop policy if exists cli_sessions_no_client_access on public.cli_sessions;
create policy cli_sessions_no_client_access on public.cli_sessions
  for all to anon, authenticated
  using (false)
  with check (false);

revoke all on public.cli_sessions from anon, authenticated;
grant select, insert, update, delete on public.cli_sessions to service_role;

-- Deletes the session at Supabase Auth: with it go the refresh tokens and, through the foreign key, the entry above. getUser()
-- fails right afterwards. An already issued access token stays valid at the Data API until it expires (an hour at most), which can't be changed for a signed token.
create or replace function public.end_cli_session(target_session uuid, target_user uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from auth.sessions s
  using public.cli_sessions c
  where s.id = target_session
    and c.session_id = s.id
    and c.user_id = target_user;
  return found;
end;
$$;

revoke execute on function public.end_cli_session(uuid, uuid) from public, anon, authenticated;
grant execute on function public.end_cli_session(uuid, uuid) to service_role;

-- Ends expired terminal sessions and deletes requests that expired more than a day ago (with them address and program). Creating a request cleans up too, but only if someone creates one.
create or replace function public.prune_cli_login()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from auth.sessions s
  using public.cli_sessions c
  where c.session_id = s.id
    and c.expires_at < now();
  delete from public.cli_device_requests where expires_at < now() - interval '1 day';
end;
$$;

revoke execute on function public.prune_cli_login() from public, anon, authenticated;
grant execute on function public.prune_cli_login() to service_role;

-- Hourly: the maximum age is thus exact to an hour, and an access token is valid for an hour anyway. pg_cron comes from the security log's migration.
select cron.schedule('prune-cli-login', '7 * * * *', 'select public.prune_cli_login()');
