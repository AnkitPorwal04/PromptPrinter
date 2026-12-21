-- 0063: the quota for chat attachments counts the objects in storage, not the rows (#377).
--
-- The browser may delete chats and messages directly (0009, 0040). The rows in message_attachments go along by cascade, the
-- objects in the bucket chat-attachments don't. Counted by rows, every deletion through the Data API would free the quota while
-- the files stay. So everything in the account's folder is counted, as with project-files (0051). security invoker: the bucket's select policy (0045) shows everyone only their folder.
--
-- An orphaned object thus counts against its account until it is gone (scripts/reconcile-project-files-storage.mjs
-- --bucket=chat-attachments, docs/SETUP.md, "Orphaned files in storage").
--
-- Repeatable. Undo: create the function from 0045 again.

create or replace function public.attachment_bytes_used()
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum((o.metadata->>'size')::bigint), 0)::bigint
  from storage.objects o
  where o.bucket_id = 'chat-attachments'
    and o.name like (select auth.uid())::text || '/%'
$$;

revoke execute on function public.attachment_bytes_used() from public, anon;
grant execute on function public.attachment_bytes_used() to authenticated;
