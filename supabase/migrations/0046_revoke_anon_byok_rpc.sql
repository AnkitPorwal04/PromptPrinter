-- PromptPrinter — set_active_byok_provider() no longer callable by anon
-- Run AFTER 0045_chat_attachments.sql.
--
-- Of the functions in the public schema exactly one was executable by `anon`, set_active_byok_provider(text). The same cause as
-- 0032 and project_summaries(): 0030 wrote only `grant execute ... to authenticated`, but CREATE FUNCTION gives EXECUTE to PUBLIC
-- unless the migration revokes it beforehand, and every role (anon included) implicitly belongs to PUBLIC.
--
-- Without consequence, checked before writing: the function is `security invoker` and filters `where user_id = auth.uid()`. For
-- an anonymous caller that is NULL, so it hits no row; besides, anon has no rights on user_api_keys at all. This closes an
-- unnecessary right, no open gap.
--
-- The guard in tests/guards/migrations.test.ts pins this class: every function granted to `authenticated` must be revoked from PUBLIC somewhere.
revoke execute on function public.set_active_byok_provider(text) from public, anon;

-- Set the right for signed-in users explicitly again, so this migration on its own is a complete, correct picture of the intended right (like 0032).
grant execute on function public.set_active_byok_provider(text) to authenticated;
