-- PromptPrinter — "About me": what Finn should know about the person
--
-- A voluntary text field in the settings (profession, language, which AI they mostly use, preferred tone). The chat adds it to
-- every turn as a block of its own, labelled (app/api/chat/turn.ts, shared/lib/about-me.ts).
--
-- The browser writes the column directly (features/settings/components/about-me.tsx), so the length limit stands here and not
-- only in the form: 1000 characters, the same number as ABOUT_ME_MAX_LENGTH. Empty means "nothing given".
--
-- Rights: profiles has had an allowlist for UPDATE since 0014; about_me is added to it. Reading is covered by the existing
-- policy profiles_self_select. Export and deletion: the export reads the column too (server/account-export.ts), deleting the account takes the row along through the foreign key.
--
-- Undo:
--   revoke update (about_me) on public.profiles from authenticated;
--   alter table public.profiles drop constraint if exists profiles_about_me_len;
--   alter table public.profiles drop column if exists about_me;
--
-- Repeatable: every step checks whether it already ran.

alter table public.profiles
  add column if not exists about_me text not null default '';

alter table public.profiles drop constraint if exists profiles_about_me_len;
alter table public.profiles
  add constraint profiles_about_me_len check (char_length(about_me) <= 1000);

grant update (about_me) on public.profiles to authenticated;
