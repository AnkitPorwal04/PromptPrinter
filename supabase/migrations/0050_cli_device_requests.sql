-- PromptPrinter — sign-in of the command line by device code
-- Run AFTER 0049_saved_prompts.sql.
--
-- The terminal app has no cookie and no password field. It asks the server for a device code, the user confirms the short user
-- code in the browser (signed in), after that the command line fetches a session of its own once (src/app/api/cli/). This table
-- holds the requests in between, ten minutes at most.
--
--   device_code_hash  SHA-256 of the device code. The code itself (32 bytes of randomness) is never stored, whoever reads the table can't fetch a session with it.
--   user_code         eight characters without vowels and without look-alikes (no 0, 1, I, O), typed in the browser. Never prefilled through a link (src/features/auth/).
--   client_name       what the device calls itself, up to 60 characters. The confirmation page shows it; it is treated as trustworthy nowhere.
--   status            pending -> approved | denied -> consumed. Fetching sets approved to consumed in ONE update (and status = 'approved'), so only one call gets the session.
--   user_id           set only once someone has decided (pending has no user).
--   last_polled_at    when the command line last asked, for the polling pause.
--
-- Only the server (service role) reads and writes. anon and authenticated get NO right, and the policy explicitly allows them
-- nothing: a table with RLS and no policy at all is the same, but it reads like an oversight (the advisor reports it that way
-- too). Newly stored data: device name and timestamps, no new recipient. With the account the rows disappear (on delete cascade).
--
-- Undo: `drop table if exists public.cli_device_requests;` (the table holds only short-lived requests, none of it is user
-- content). The code under src/app/api/cli/ then answers with 503.
--
-- Repeatable: every step checks whether it already ran.

create table if not exists public.cli_device_requests (
  id uuid primary key default gen_random_uuid(),
  device_code_hash text not null unique,
  user_code text not null unique,
  client_name text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'denied', 'consumed')),
  user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  last_polled_at timestamptz,
  constraint cli_device_requests_hash_format check (device_code_hash ~ '^[0-9a-f]{64}$'),
  constraint cli_device_requests_user_code_format check (user_code ~ '^[BCDFGHJKLMNPQRSTVWXZ2-9]{8}$'),
  constraint cli_device_requests_client_name_len check (char_length(client_name) <= 60),
  constraint cli_device_requests_user_by_status check ((status = 'pending') = (user_id is null))
);

-- Clean-up runs over expires_at, and the foreign key to auth.users gets its index, otherwise every account deletion becomes a full scan of this table (like 0047).
create index if not exists cli_device_requests_expires_idx
  on public.cli_device_requests (expires_at);
create index if not exists cli_device_requests_user_idx
  on public.cli_device_requests (user_id)
  where user_id is not null;

alter table public.cli_device_requests enable row level security;

drop policy if exists cli_device_requests_no_client_access on public.cli_device_requests;
create policy cli_device_requests_no_client_access on public.cli_device_requests
  for all to anon, authenticated
  using (false)
  with check (false);

-- The rights explicitly, not left to the default rights (like billing_events in 0039).
revoke all on public.cli_device_requests from anon, authenticated;
grant select, insert, update, delete on public.cli_device_requests to service_role;
