-- PromptPrinter — remove the target tool completely
-- Run AFTER 0043_drop_stripe_remnants.sql, and only once the code that no
-- longer reads or writes conversations.target is deployed: the previous code
-- writes `target` on every chat turn and would fail against a dropped column.
--
-- The target-tool choice in the chat is gone again: nobody used it, and in the audit test the model ignored the chosen tool
-- anyway and asked for it nonetheless. Finn asks for the tool in the conversation itself (CHAT_SYSTEM_PROMPT). With the choice
-- go three places that store this value:
--
--   1. conversations.target — the column itself. Its CHECK (conversations_target_len, 0034) and any column grants go with it.
--   2. projects.context->'target' — the structure field "target AI" of the rail. buildProjectContext ignores the key, here the old values are deleted.
--   3. generations.outputs->'target' — the copy on "Save prompt".
--
-- When cleaning up projects, updated_at stays put: the trigger projects_updated_at (0001) would otherwise set every affected
-- project to "just updated" and shift the project list's sorting, for a change the user never made. generations has no such trigger.
--
-- Idempotent: every step is a no-op if it already ran.

alter table public.conversations drop column if exists target;

alter table public.projects disable trigger projects_updated_at;
update public.projects set context = context - 'target' where context ? 'target';
alter table public.projects enable trigger projects_updated_at;

update public.generations set outputs = outputs - 'target' where outputs ? 'target';
