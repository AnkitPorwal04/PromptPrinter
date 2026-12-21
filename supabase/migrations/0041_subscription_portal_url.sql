-- PromptPrinter — record the customer portal address from Lemon Squeezy
-- Run AFTER 0040_messages_owner_delete.sql.
--
-- An active Pro subscription couldn't be cancelled anywhere in the app — the only sentence about cancelling stood in a branch of
-- billing/page.tsx that a running subscription never reaches (it applies only if subscription_renews_at is NOT set; the webhook
-- sets it on every active subscription). Lemon Squeezy delivers the customer portal address (attributes.urls.customer_portal) on
-- every subscription event, it just was never stored.
--
-- The same grant logic as the other subscription_* columns (0039): read yes, write only the service-role client in the webhook —
-- otherwise every user could write an arbitrary URL into their own profile, which the billing page would then output unchecked as a link.

alter table public.profiles
  add column if not exists subscription_portal_url text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_subscription_portal_url_len'
  ) then
    alter table public.profiles
      add constraint profiles_subscription_portal_url_len check (
        char_length(subscription_portal_url) <= 2000
      );
  end if;
end $$;

grant select (subscription_portal_url) on public.profiles to authenticated;
