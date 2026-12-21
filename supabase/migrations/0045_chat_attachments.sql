-- PromptPrinter — photos and files on chat messages
-- Run AFTER 0044_drop_conversation_target.sql, and BEFORE the code that writes
-- message_attachments is deployed: that code inserts into this table on every
-- turn that carries an attachment and would fail against a missing one. Unlike
-- 0044 the order is reversed here: the migration is purely additive, the old code doesn't know the table and doesn't mind it.
--
-- The chat has a "+" button (add photos or files). An attachment consists of two parts that are only something together:
--
--   1. the object in the private bucket `chat-attachments` (the bytes),
--   2. a row in `message_attachments` (who owns it, which message it hangs on, what it is called).
--
-- WHY TWO PARTS AND NOT ONLY ONE: the bytes don't belong in the database. The Supabase project has 500 MB of database but 1 GB
-- of storage, and a screenshot lies at a few hundred KB. The row is the connection to the message, deleting cascades through it
-- (chat, project, account) and through it the interface sees what hangs on a message.
--
-- WHY THE BUCKET HAS NO INSERT POLICY: uploading happens exclusively in /api/chat, through the service-role client, after the
-- route has checked magic bytes, text encoding, sizes and the account's storage quota. With an insert policy for `authenticated`
-- a user could put any number of objects into their own folder from the browser console, on no message, past every check. 0029
-- chased exactly this hole on the project bucket after the fact; here it doesn't arise at all. The same line as project_brains
-- (0037): what only the route may write gets no write grant for the client.
--
-- WHAT THE CLIENT MAY DO: read (the preview needs a signed address that the server creates with the user JWT, so select) and
-- delete (the clean-up path when deleting a chat or project runs in the browser, as with project-files, see delete-project.tsx).
-- An object is never deleted without its row: first the row (by deleting the chat), then the object.
--
-- Storage objects do NOT cascade with the row. If an object stays behind (network error while cleaning up), it costs space and
-- nothing else, it is never delivered. scripts/reconcile-project-files-storage.mjs finds such orphans.

create table if not exists public.message_attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  -- Redundant with message_id, on purpose: clean-up when deleting a chat or project asks "all attachments of this conversation(s)", and that should work without a detour through messages.
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 255),
  kind text not null check (kind in ('image', 'text')),
  -- Exactly the four types the route stores. Text files are always stored as text/plain, never with the type the browser claims: an uploaded .html is thus never delivered as HTML.
  media_type text not null
    check (media_type in ('image/png', 'image/jpeg', 'image/webp', 'text/plain')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 2097152),
  storage_path text not null unique check (char_length(storage_path) <= 400),
  created_at timestamptz not null default now(),
  constraint message_attachments_kind_matches_media
    check ((kind = 'image') = (media_type like 'image/%'))
);

-- The chat page loads the attachments per message, clean-up per chat, the quota check and deleting the account per user.
create index if not exists message_attachments_message_idx
  on public.message_attachments(message_id);
create index if not exists message_attachments_conversation_idx
  on public.message_attachments(conversation_id);
create index if not exists message_attachments_user_idx
  on public.message_attachments(user_id);

-- ─── At most four attachments per message ──────────────────────────────────
-- The same number as MAX_ATTACHMENTS_PER_MESSAGE (chat-limits.ts), importable by no migration, so present twice. Only the server
-- writes, and it checks the limit anyway: this is the limit for the day someone else writes, in the form 0022 set it for project_files.
create or replace function public.enforce_message_attachment_limit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select count(*) from public.message_attachments where message_id = new.message_id) >= 4 then
    raise exception 'Anhang-Limit je Nachricht erreicht (4)';
  end if;
  return new;
end;
$$;

drop trigger if exists message_attachments_limit on public.message_attachments;
create trigger message_attachments_limit before insert on public.message_attachments
  for each row execute function public.enforce_message_attachment_limit();

-- Runs only from the trigger, must never be callable via RPC (like 0003/0022).
revoke execute on function public.enforce_message_attachment_limit()
  from public, anon, authenticated;

-- ─── Attachment storage used by the signed-in account ──────────────────────
-- The route checks before every upload whether the account still has room (MAX_ATTACHMENT_STORAGE_PER_USER, chat-limits.ts). As
-- a function and not as a `select size_bytes ...` in client code: PostgREST cuts a response at max-rows (default 1000), and an
-- account with many small text files would then unnoticed lie under its real sum.
--
-- security invoker: runs as the signed-in user, so the RLS policy below limits the sum to own rows by itself. The explicit
-- user_id comparison is the usual second line (defense in depth).
create or replace function public.attachment_bytes_used()
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(size_bytes), 0)::bigint
  from public.message_attachments
  where user_id = (select auth.uid())
$$;

-- Callable only by signed-in users, not by anon (like 0032).
revoke execute on function public.attachment_bytes_used() from public, anon;
grant execute on function public.attachment_bytes_used() to authenticated;

-- ─── Row Level Security ────────────────────────────────────────────────────
alter table public.message_attachments enable row level security;

-- `(select auth.uid())` instead of `auth.uid()`: house standard since 0035. Applies to tables in the public schema, not to storage.objects (see 0036).
drop policy if exists message_attachments_owner_select on public.message_attachments;
create policy message_attachments_owner_select on public.message_attachments
  for select using ((select auth.uid()) = user_id);

-- Deliberately ONLY select. Insert and delete exist exclusively through the route's service-role client (insert) and through the
-- cascade from deleting the message, conversation or account (delete). Referential actions run without RLS, a delete grant isn't needed for that.
grant select on public.message_attachments to authenticated;

-- ─── chat-attachments storage bucket ───────────────────────────────────────
-- Private. The interface gets only short-lived signed addresses. 2 MB object limit (largest allowed image: 1 MB, largest text
-- file: 200 KB, the headroom is the value from message_attachments.size_bytes). The allowed MIME types are reliable here, unlike
-- with project-files (0012): the server sets the type itself, the browser has no say.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-attachments',
  'chat-attachments',
  false,
  2097152,
  array['image/png', 'image/jpeg', 'image/webp', 'text/plain']
)
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Path: {userId}/{conversationId}/{attachmentId}.{ext}. The first segment is the owner, exactly as with project-files.
--
-- Bare `auth.uid()`, NOT `(select auth.uid())`: 0036 describes why the InitPlan rewrite broke uploads on storage.objects. These
-- two policies don't read storage.objects themselves and wouldn't be affected, but a schema in which every storage policy looks
-- the same is what the next reader doesn't want to "correct".
drop policy if exists chat_attachments_owner_select on storage.objects;
create policy chat_attachments_owner_select on storage.objects
  for select using (
    bucket_id = 'chat-attachments'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists chat_attachments_owner_delete on storage.objects;
create policy chat_attachments_owner_delete on storage.objects
  for delete using (
    bucket_id = 'chat-attachments'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Keine insert-Policy, siehe oben. Der Service-Role-Client umgeht RLS.
