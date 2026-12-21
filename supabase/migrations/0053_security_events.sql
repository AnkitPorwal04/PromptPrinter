-- PromptPrinter — security log (events that have to stay)
--
-- Vercel Hobby's log holds an hour. Changes to own keys, to the consent to Z.ai and the deletion of an account must be traceable
-- weeks later, for example after an account takeover or with a disputed consent. src/server/security/security-events.ts writes them here, in addition to the log.
--
--   event     Name of the action, for example api_key.saved.
--   user_id   Identifier of the account. Deliberately WITHOUT a foreign key: "account deleted" must outlive the account. With the account all other data disappears, these rows stay until the 180 days expire.
--   details   Short details such as the provider, never an address, a key or content (safeSecurityContext checks that).
--
-- Append only: anon and authenticated get no right, service_role may read and write, but neither change nor delete. So even
-- whoever has the service-role key can't rewrite the log. Only prune_security_events() can delete, and only what is older than 180 days.
--
-- The job runs in the database (pg_cron), not in the app: the log should be cleaned up even if nobody uses the site, and a cron from Vercel would need another secret.
--
-- Undo:
--   select cron.unschedule('prune-security-events');
--   drop function if exists public.prune_security_events();
--   drop table if exists public.security_events;
-- pg_cron may stay as long as no other job needs it: drop extension deletes all jobs.
--
-- Repeatable: every step checks whether it already ran.

create table if not exists public.security_events (
  id uuid primary key default gen_random_uuid(),
  event text not null,
  user_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint security_events_event_len check (char_length(event) between 1 and 80)
);

-- Clean-up runs over created_at, the search for an incident over the account.
create index if not exists security_events_created_idx
  on public.security_events (created_at);
create index if not exists security_events_user_idx
  on public.security_events (user_id, created_at desc)
  where user_id is not null;

alter table public.security_events enable row level security;

drop policy if exists security_events_no_client_access on public.security_events;
create policy security_events_no_client_access on public.security_events
  for all to anon, authenticated
  using (false)
  with check (false);

revoke all on public.security_events from anon, authenticated;
revoke all on public.security_events from service_role;
grant select, insert on public.security_events to service_role;

create or replace function public.prune_security_events()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed bigint;
begin
  delete from public.security_events where created_at < now() - interval '180 days';
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke execute on function public.prune_security_events() from public, anon, authenticated;
grant execute on function public.prune_security_events() to service_role;

create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

-- Daily at 03:17 UTC. The name makes it repeatable: a second run replaces the job.
select cron.schedule('prune-security-events', '17 3 * * *', 'select public.prune_security_events()');
