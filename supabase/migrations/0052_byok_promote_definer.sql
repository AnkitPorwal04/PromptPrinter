-- PromptPrinter — an account with an active own key can be deleted again
--
-- The trigger user_api_keys_promote_next runs after a key is deleted and sets the next one active. If the deletion comes as a
-- cascade from auth.users, it fires only at the end of the outer statement and thus under the auth server's role
-- (supabase_auth_admin). That role may not change public.user_api_keys, Postgres aborts, and the whole deletion fails:
-- /api/account answered 500, the account remained. e2e/account-deletion.spec.ts pins this.
--
-- With security definer the function runs under its owner. It changes only rows of the account whose key was just deleted.
-- Nobody can call it: triggers need no execute right, search_path is already empty.
--
-- Undo: `alter function public.promote_next_byok_key() security invoker;` Then the deletion fails again.
--
-- Repeatable.

alter function public.promote_next_byok_key() security definer;

revoke execute on function public.promote_next_byok_key() from public, anon, authenticated, service_role;
