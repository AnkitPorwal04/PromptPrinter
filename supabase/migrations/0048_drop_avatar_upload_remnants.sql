-- PromptPrinter — clear away remnants of the removed profile picture upload
-- Run AFTER 0047_billing_events_user_index.sql.
--
-- The upload is removed (`avatar-upload.tsx` doesn't exist any more, nothing reads `profiles.avatar_url`). Its rights stayed:
--
--   * Bucket `avatars` is public (0006), 2 MB, images (0027).
--   * `avatars_owner_insert` / `avatars_owner_update` let every signed-in account upload and overwrite under `{uid}/avatar`.
--     That is free, publicly reachable image storage on the project's Supabase domain, which the app never shows and which would be attributed to the project.
--   * `profiles.avatar_url` is writable for `authenticated` (0014).
--
-- What has no function any more has no rights any more. Checked against production (read only): one object in the bucket (the
-- one from before 0027), one row with `avatar_url` set, four policies on the bucket.
--
-- 1) Writing no longer allowed: insert and update policy gone.
drop policy if exists avatars_owner_insert on storage.objects;
drop policy if exists avatars_owner_update on storage.objects;

-- 2) Select and delete policy stay, on purpose. Deleting an account still clears `{uid}/avatar` away
--    (`src/app/api/account/route.ts`, a call without a hit is harmless), and an owner can remove an old object themselves.
--
-- 3) Bucket private. A public bucket delivers every object to anyone, without RLS; the one old object is thus no longer
--    retrievable. The object itself stays (data, not this migration), it disappears with the account.
update storage.buckets
set public = false
where id = 'avatars';

-- 4) The column stays (data, export), but is no longer writable. 0014 granted the rights per column (`grant update (display_name,
--    avatar_url, settings)`), so the revoke works per column.
revoke update (avatar_url) on public.profiles from authenticated;
