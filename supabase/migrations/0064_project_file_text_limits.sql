-- 0064: length limits for the text columns of project_files (#378).
--
-- name, mime and storage_path are written by the browser directly; the other such columns are limited by 0034. The name goes
-- into the context of every project chat and into the memory analysis, and the per-account ceiling (0051) counts only rows here.
-- 255 characters like message_attachments.name (0045); the app's path is {account}/{project}/{id}-{name, 120 characters at most}.
--
-- Repeatable. Undo: delete the three constraints.

alter table public.project_files drop constraint if exists project_files_name_len;
alter table public.project_files
  add constraint project_files_name_len check (char_length(name) between 1 and 255);

alter table public.project_files drop constraint if exists project_files_mime_len;
alter table public.project_files
  add constraint project_files_mime_len check (char_length(mime) <= 255);

alter table public.project_files drop constraint if exists project_files_storage_path_len;
alter table public.project_files
  add constraint project_files_storage_path_len check (char_length(storage_path) <= 1024);
