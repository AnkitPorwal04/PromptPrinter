-- 0065: which rights anon and authenticated have on the tables stands entirely in the migrations (#379).
--
-- The older tables grant only what should be allowed, and rely on the database giving new tables nothing by itself for anon and
-- authenticated. That holds in production and in the local stack (supabase/roles.sql), but not in every installation: with such
-- default rights authenticated could, say, write its own project memory or bend a project file's path. Here, per table, first
-- everything is revoked, then exactly what the app needs is granted. The other tables revoke themselves since their creation.
--
-- Where a policy for all allowed more than the rights, there is one per allowed statement.
--
-- Repeatable. No undo needed: the rights are those granted by 0002 to 0060.

revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, settings, about_me) on public.profiles to authenticated;

revoke all on public.projects from anon, authenticated;
grant select, insert, update, delete on public.projects to authenticated;

revoke all on public.conversations from anon, authenticated;
grant select, insert, update, delete on public.conversations to authenticated;

revoke all on public.messages from anon, authenticated;
grant select, insert, delete on public.messages to authenticated;

revoke all on public.saved_prompts from anon, authenticated;
grant select, insert, delete on public.saved_prompts to authenticated;
grant update (outputs) on public.saved_prompts to authenticated;

revoke all on public.project_files from anon, authenticated;
grant select, insert, delete on public.project_files to authenticated;

revoke all on public.project_brains from anon, authenticated;
grant select on public.project_brains to authenticated;

revoke all on public.message_attachments from anon, authenticated;
grant select on public.message_attachments to authenticated;

revoke all on public.user_api_keys from anon, authenticated;
grant select (id, user_id, provider, label, base_url, model, created_at, is_active)
  on public.user_api_keys to authenticated;

-- ─── project_files ─────────────────────────────────────────────────────────
-- Read, create, delete; a row is never changed (the file trigger checks only on creation).
drop policy if exists project_files_owner on public.project_files;
drop policy if exists project_files_owner_select on public.project_files;
create policy project_files_owner_select on public.project_files
  for select using ((select auth.uid()) = user_id);

drop policy if exists project_files_owner_insert on public.project_files;
create policy project_files_owner_insert on public.project_files
  for insert with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.projects p
      where p.id = project_files.project_id and p.user_id = (select auth.uid())
    )
  );

drop policy if exists project_files_owner_delete on public.project_files;
create policy project_files_owner_delete on public.project_files
  for delete using ((select auth.uid()) = user_id);

-- ─── project_brains ────────────────────────────────────────────────────────
-- The browser reads, the server writes (service role, past RLS).
drop policy if exists project_brains_owner on public.project_brains;
drop policy if exists project_brains_owner_select on public.project_brains;
create policy project_brains_owner_select on public.project_brains
  for select using ((select auth.uid()) = user_id);

-- ─── user_api_keys ─────────────────────────────────────────────────────────
-- As 0060: the server writes.
drop policy if exists user_api_keys_owner on public.user_api_keys;
drop policy if exists user_api_keys_owner_select on public.user_api_keys;
create policy user_api_keys_owner_select on public.user_api_keys
  for select using ((select auth.uid()) = user_id);
