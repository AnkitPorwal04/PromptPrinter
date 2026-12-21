-- PromptPrinter — index on billing_events.user_id (Supabase advisor)
-- Run AFTER 0046_revoke_anon_byok_rpc.sql.
--
-- The performance advisor reports: `billing_events_user_id_fkey` (0039, `user_id uuid references auth.users(id) on delete set
-- null`) has no index covering the column. Without one Postgres reads the whole table on every account deletion (the rows are
-- set to NULL, not deleted) and on every query by `user_id`.
--
-- The table is empty today, so the index costs nothing. It grows with every webhook event and is deliberately never emptied,
-- only detached from the account (0039). The later the index comes, the longer `create index` locks the table against writes.
--
-- Deliberately no partial index (`where user_id is not null`): the advisor recognises a foreign key as covered only if an index
-- leads with the column unconditionally, and the few NULL rows save no space that matters.
--
-- The five "unused" indexes the advisor names in the same run stay: they stem from targeted measurements (0033, 0039), with six accounts there are no queries that could use them.
create index if not exists billing_events_user_idx
  on public.billing_events (user_id);
