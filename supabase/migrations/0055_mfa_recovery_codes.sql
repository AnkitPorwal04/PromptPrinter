-- PromptPrinter — recovery codes for the second factor
--
-- The TOTP sign-in itself lies with Supabase Auth (auth.mfa_factors), here stands only the way back when the device is lost.
-- Supabase Auth brings its own codes only as a switched-off test feature (switch on the server and in the client), which a way
-- back from the own account must not rest on. Hence this table: whoever loses their device signs in with the password, redeems
-- a code, and the server removes the factor (src/app/api/auth/mfa/route.ts).
--
--   code_hash   SHA-256 of account and code. The codes themselves (about 77 bits of randomness) the user sees exactly once, whoever reads the table can do nothing with them.
--   used_at     set as soon as the code is redeemed. Redeeming is a single update that hits only an open row: the same code applies only once, even with two simultaneous requests.
--
-- Only the server (service role) reads and writes. With the account the rows disappear (on delete cascade).
--
-- Undo: `drop table if exists public.mfa_recovery_codes;` Whoever then loses their device gets back only through the operator (docs/SETUP.md, "Second factor").
--
-- Repeatable: every step checks whether it already ran.

create table if not exists public.mfa_recovery_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  constraint mfa_recovery_codes_hash_format check (code_hash ~ '^[0-9a-f]{64}$'),
  constraint mfa_recovery_codes_unique unique (user_id, code_hash)
);

alter table public.mfa_recovery_codes enable row level security;

drop policy if exists mfa_recovery_codes_no_client_access on public.mfa_recovery_codes;
create policy mfa_recovery_codes_no_client_access on public.mfa_recovery_codes
  for all to anon, authenticated
  using (false)
  with check (false);

revoke all on public.mfa_recovery_codes from anon, authenticated;
grant select, insert, update, delete on public.mfa_recovery_codes to service_role;
