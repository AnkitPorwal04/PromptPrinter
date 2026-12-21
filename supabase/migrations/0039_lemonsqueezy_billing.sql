-- PromptPrinter — record the subscription state from Lemon Squeezy
-- Run AFTER 0038_project_file_sources.sql.
--
-- Until now activation ran by hand — there was no place where a subscription's state would have stood. This migration creates it,
-- the webhook (/api/webhooks/lemonsqueezy) fills it.
--
-- ─── Why columns on profiles and no table of its own ───────────────────────
-- An account has exactly one subscription (one product, one price). `plan` already stands here and is read on EVERY authenticated
-- page; the subscription state belongs where the decision falls that it justifies. A table of its own would saddle every plan check
-- with a join or a second query, for a 1:1 relationship. The history stands instead in billing_events below, where it belongs.
--
-- ─── Why no CHECK on subscription_status ───────────────────────────────────
-- `plan` has one (0001), and that is right: those are OUR values. The subscription status, by contrast, comes from Lemon Squeezy
-- (on_trial, active, paused, past_due, unpaid, cancelled, expired). If a CHECK led this list, a future new status would make the
-- webhook abort with a constraint error — at exactly the place that should track the payment state. So the length is limited, not
-- the meaning (the same line as 0034).

alter table public.profiles
  add column if not exists subscription_id text,
  add column if not exists subscription_customer_id text,
  add column if not exists subscription_status text,
  add column if not exists subscription_renews_at timestamptz,
  add column if not exists subscription_ends_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass and conname = 'profiles_subscription_ids_len'
  ) then
    alter table public.profiles
      add constraint profiles_subscription_ids_len check (
        char_length(subscription_id) <= 100
        and char_length(subscription_customer_id) <= 100
        and char_length(subscription_status) <= 50
      );
  end if;
end $$;

-- The second way to assign an event to an account when custom_data is missing (subscription events always carry the customer
-- number, not always the account ID). Partial, because the column is NULL for all non-payers and an index over nothing but NULLs only costs space.
create index if not exists profiles_subscription_customer_idx
  on public.profiles (subscription_customer_id)
  where subscription_customer_id is not null;

-- Read yes, write no. The billing page shows status and renewal, writing happens exclusively in the webhook through the
-- service-role client. An UPDATE grant here would mean: every signed-in user sets their subscription to "active" from the browser
-- console. The columns therefore deliberately do NOT stand in the grant from 0014/0020 that makes display_name, avatar_url and settings writable.
grant select (
  subscription_id,
  subscription_customer_id,
  subscription_status,
  subscription_renews_at,
  subscription_ends_at
) on public.profiles to authenticated;

-- ─── Event log, also the double protection ─────────────────────────────────
-- Lemon Squeezy redelivers on every non-2xx, and a successful event can arrive twice too. `event_key` is the fingerprint of the
-- raw body: a repeat of the same delivery has the same one, a real later change (other updated_at) another. The unique index is
-- thus the real lock, not the check in code — two simultaneous deliveries can't both slip through.
create table if not exists public.billing_events (
  id uuid primary key default gen_random_uuid(),
  event_name text not null,
  event_key text not null unique,
  resource_id text,
  -- Stays as a record when the account is deleted: the row carries no personal data, only the payment provider's identifiers.
  user_id uuid references auth.users(id) on delete set null,
  status text not null default 'processing'
    check (status in ('processing', 'processed', 'ignored', 'failed')),
  detail text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint billing_events_text_len check (
    char_length(event_name) <= 100
    and char_length(event_key) <= 100
    and char_length(resource_id) <= 100
    and char_length(detail) <= 500
  )
);

alter table public.billing_events enable row level security;

-- Deliberately WITHOUT a policy: RLS on and not a single policy means anon and authenticated see nothing. That is no gap but the
-- intent — this is operational data, no user content. The service-role client bypasses RLS anyway, but the rights are still
-- granted explicitly instead of being left to Supabase's default rights: a grant you read is better than one you assume.
revoke all on public.billing_events from anon, authenticated;
grant select, insert, update on public.billing_events to service_role;

-- For the operator's clean-up view: "what went wrong most recently".
create index if not exists billing_events_status_created_idx
  on public.billing_events (status, created_at desc);

drop trigger if exists billing_events_set_updated_at on public.billing_events;
create trigger billing_events_set_updated_at
  before update on public.billing_events
  for each row execute function public.set_updated_at();
