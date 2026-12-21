-- PromptPrinter — only the server switches the active own key now
--
-- The route api/settings/api-key writes user_api_keys with the service-role key, 0060 revokes the write rights from
-- authenticated. Switching must stay a single statement, otherwise there would briefly be no or two active keys (the partial
-- unique index from 0030 rejects two), so a function like set_active_byok_provider from 0030. With the service-role key
-- auth.uid() is empty, so this version takes the account as an argument and is executable only by service_role. The route passes
-- the checked session, never a value from the browser.
--
-- Additive only: today's code doesn't call it, the migration can run before the code.
--
-- Undo: `drop function if exists public.set_active_byok_provider_for(uuid, text);` (undo only after 0060, otherwise the route can no longer switch).

create or replace function public.set_active_byok_provider_for(target_user uuid, target_provider text)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.user_api_keys
  set is_active = (provider = target_provider)
  where user_id = target_user;
$$;

revoke execute on function public.set_active_byok_provider_for(uuid, text) from public, anon, authenticated;
grant execute on function public.set_active_byok_provider_for(uuid, text) to service_role;
