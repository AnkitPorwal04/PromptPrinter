-- PromptPrinter — project files as analysis sources (Project Brain)
-- Run AFTER 0037_project_brains.sql.
--
-- 0012/0022/0029 tailored a project's files to "a few notes": .md/.txt/.json/.csv, 10 of 200 KB. The project memory, by contrast,
-- analyses what a project actually consists of — package.json, lockfile, tsconfig, next.config, migrations, screenshots. This
-- migration updates the three places where the old limits hang on the server side (trigger, storage policy, bucket limit), and
-- keeps them congruent with src/features/projects/lib/project-files.ts.
--
-- WHY PER KIND AND NOT ONE NUMBER: a lockfile regularly lies at several hundred KB, a screenshot at one to two MB, a config file
-- at a few KB. One shared upper limit would be either too small for images or needlessly generous for text files. The limit that
-- really binds the storage use is therefore not the per-file one but the sum per project (25 MB) further below.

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
begin
  -- Anzahl (war 10, siehe MAX_FILES_PER_PROJECT).
  if (select count(*) from public.project_files where project_id = new.project_id) >= 20 then
    raise exception 'Projekt-Dateilimit erreicht (20)';
  end if;

  -- Extension allowlist, mirrored from project-files.ts.
  if lower(new.name) !~ '\.(md|txt|json|csv|yaml|yml|toml|xml|ini|ts|tsx|js|jsx|mjs|cjs|css|scss|html|svg|sql|prisma|graphql|py|go|rb|rs|php|java|kt|swift|vue|svelte|astro|png|jpg|jpeg|webp|lock)$' then
    raise exception 'Dateityp nicht erlaubt';
  end if;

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

-- ─── Storage: bucket size and object count ─────────────────────────────────
-- The bucket limit is a single number for all objects, so it must carry the largest allowed single file (2 MB, images). The finer
-- graduation per kind is done by the trigger above; without a matching row in project_files an uploaded object is dead weight
-- anyway, which the policy's count limit further below also bounds.
update storage.buckets set file_size_limit = 2097152 where id = 'project-files';

-- Identical to 0029, only with the new upper limit (was 10). The rest of the policy stays word for word, including the qualifying
-- of objects.name documented there — an unqualified `name` binds to the wrong table in the subqueries (projects.name is the project title).
drop policy if exists project_files_owner_insert on storage.objects;
create policy project_files_owner_insert on storage.objects
  for insert with check (
    bucket_id = 'project-files'
    and (storage.foldername(objects.name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.projects p
      where p.id::text = (storage.foldername(objects.name))[2]
        and p.user_id = (select auth.uid())
    )
    and (
      select count(*)
      from storage.objects o
      where o.bucket_id = 'project-files'
        and o.name like (select auth.uid())::text || '/' || (storage.foldername(objects.name))[2] || '/%'
    ) < 20
  );
