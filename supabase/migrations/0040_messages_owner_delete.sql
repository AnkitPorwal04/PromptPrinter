-- PromptPrinter — an own message may disappear again
-- Run AFTER 0039_lemonsqueezy_billing.sql.
--
-- The user's message is written BEFORE the model call, so a closed tab no longer swallows it. The price is a new case — if the
-- provider call fails, a question without an answer stands in the database, while the interface rolls it back and restores the
-- input. Without a way to take it back, display and database would drift apart: after a reload the question would be there again,
-- and the sidebar would hold a chat that consists only of it.
--
-- `messages` had only policies for insert and select. A single message was thus undeletable; deleting went only through the
-- conversation (ON DELETE CASCADE).
--
-- NOTE ON A DEAD GRANT, not touched here: `messages` carries an update grant for `authenticated`, but NO update policy. RLS thus
-- refuses every UPDATE, the grant leads nowhere. Nobody notices because nothing in the code updates. Left standing deliberately
-- instead of removed in passing: that belongs in a clean-up step of its own with its own check, not in a migration that does
-- something else. Whoever builds "edit message" later stumbles exactly here and finds this paragraph.

drop policy if exists messages_owner_delete on public.messages;
create policy messages_owner_delete on public.messages
  for delete using ((select auth.uid()) = user_id);

-- `(select auth.uid())` instead of `auth.uid()`: house standard since 0035, so the planner evaluates the call once per query instead of once per row.

grant delete on public.messages to authenticated;
