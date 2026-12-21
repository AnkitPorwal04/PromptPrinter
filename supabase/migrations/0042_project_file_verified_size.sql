-- PromptPrinter — real storage size instead of the client-written column
-- Run AFTER 0041_subscription_portal_url.sql.
--
-- enforce_project_file_limit() (0022, last changed in 0038) checked the per-file and per-project limits against new.size_bytes —
-- a column the client supplies itself on INSERT (project-files.tsx: `size_bytes: file.size`), without anything ever checking it
-- against the bytes actually uploaded. The upload flow first uploads via storage.upload() (the real object lands in
-- storage.objects, with the true size in metadata->>'size'), and inserts the project_files row AFTERWARDS — a client that gives a
-- smaller number in the second step undercuts both the per-kind limit (200 KB text / 1 MB lockfile) and the 25 MB project budget,
-- up to the bucket's own limit of 2 MB per object (storage.buckets.file_size_limit, 0038) — 20 files of 2 MB are up to 40 MB instead of the intended 25.
--
-- The storage API fills storage.objects.metadata when actually writing the bytes, the client has no influence on that. The
-- trigger now reads the size from there and writes it back into new.size_bytes too, instead of leaving the client's value
-- unchanged — otherwise the stored number would stay wrong (UI, budget sum of future inserts, brain-sources.ts) even though the
-- trigger itself enforced correctly. SECURITY INVOKER: the function runs with the caller's rights, storage.objects' own RLS
-- policy (project_files_owner_select, 0012) lets only the own objects be seen anyway — if an insert references a storage_path
-- that doesn't exist or doesn't belong to the caller, the query returns no row, and the trigger rejects instead of accepting a guessed size.

create or replace function public.enforce_project_file_limit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  is_lockfile boolean;
  is_image boolean;
  max_bytes int;
  used_bytes bigint;
  real_bytes int;
begin
  -- Anzahl (war 10, siehe MAX_FILES_PER_PROJECT).
  if (select count(*) from public.project_files where project_id = new.project_id) >= 20 then
    raise exception 'Projekt-Dateilimit erreicht (20)';
  end if;

  -- Extension allowlist, mirrored from project-files.ts.
  if lower(new.name) !~ '\.(md|txt|json|csv|yaml|yml|toml|xml|ini|ts|tsx|js|jsx|mjs|cjs|css|scss|html|svg|sql|prisma|graphql|py|go|rb|rs|php|java|kt|swift|vue|svelte|astro|png|jpg|jpeg|webp|lock)$' then
    raise exception 'Dateityp nicht erlaubt';
  end if;

  -- The bytes actually written, not what the client claims. No row here means: no matching object exists or it doesn't belong to
  -- the caller (storage.objects' own RLS already applies).
  select (metadata->>'size')::int into real_bytes
  from storage.objects
  where bucket_id = 'project-files' and name = new.storage_path;

  if real_bytes is null then
    raise exception 'Datei wurde nicht gefunden';
  end if;
  new.size_bytes := real_bytes;

  -- Lockfiles first: package-lock.json is also .json, pnpm-lock.yaml is also .yaml. Without this order an 800 KB lockfile would
  -- get the 200 KB text limit and be rejected (fileKind() does it the same way).
  is_lockfile := lower(new.name) ~ '(^|/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|cargo\.lock|composer\.lock|gemfile\.lock|poetry\.lock|pubspec\.lock)$'
    or lower(new.name) ~ '\.lock$';
  is_image := lower(new.name) ~ '\.(png|jpg|jpeg|webp)$';

  max_bytes := case
    when is_lockfile then 1048576   -- MAX_LOCKFILE_BYTES, 1 MB
    when is_image then 2097152      -- MAX_IMAGE_BYTES, 2 MB
    else 204800                     -- MAX_TEXT_FILE_BYTES, 200 KB
  end;

  if new.size_bytes > max_bytes then
    raise exception 'Datei zu gross';
  end if;

  -- Sum per project (MAX_PROJECT_FILE_BYTES). The real limit, since single files may be 2 MB: without it 20 × 2 MB = 40 MB would be open per project, times the plan's project count.
  select coalesce(sum(size_bytes), 0) into used_bytes
  from public.project_files where project_id = new.project_id;

  if used_bytes + new.size_bytes > 26214400 then
    raise exception 'Projekt-Speicherlimit erreicht';
  end if;

  return new;
end;
$$;

revoke execute on function public.enforce_project_file_limit() from public, anon, authenticated;
