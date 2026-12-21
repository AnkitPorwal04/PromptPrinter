-- PromptPrinter — dead Stripe remnants removed from the schema
-- Run AFTER 0042_project_file_verified_size.sql.
--
-- Stripe was replaced without remainder by Lemon Squeezy (see 0039_lemonsqueezy_billing.sql), no Stripe reference is left in the
-- code — checked by grep over src/ and package.json. In the database three remnants from 0001_init.sql still stood:
--
-- 1. The table `subscriptions` (stripe_subscription_id, stripe_price_id): its role is taken over since 0039 by the
--    subscription_* columns on profiles plus billing_events. No code path reads or writes `subscriptions` any more.
-- 2. `profiles.stripe_customer_id`: replaced by `profiles.subscription_customer_id` (0039), likewise unread.
-- 3. `profiles_stripe_idx`: the index on the dead column, reported as unused by the Supabase advisor.
--
-- `drop table` takes the table's policy, updated_at trigger and own index along automatically (CASCADE isn't needed for that,
-- those are all objects ON the table). `drop index` before `drop column`, because an index on a just-dropped column disappears
-- automatically anyway — the explicit order is only for readability, no technical requirement.

drop table if exists public.subscriptions;

drop index if exists public.profiles_stripe_idx;

alter table public.profiles
  drop column if exists stripe_customer_id;
