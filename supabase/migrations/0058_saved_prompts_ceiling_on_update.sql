-- PromptPrinter — the byte limit for saved prompts applies on changing too
--
-- 0051 checks the per-account ceiling (20 MiB in outputs, ACCOUNT_CEILINGS.savedPrompts in shared/lib/plans.ts) only after an
-- INSERT. authenticated may change outputs, though (column right from 0026, that is how the list saves an edited prompt), up to
-- 200,000 bytes per row (0021). Creating many small rows and then enlarging each brought an account to about 1 GB instead of 20 MiB.
--
-- This trigger checks after every UPDATE the sum of each account whose outputs the statement changed, counted as in 0051 as
-- space occupied in the table (pg_column_size). It takes the same lock as 0051 (same key), so an insert and a change of the same account don't slip past the limit at the same time.
--
-- Deliberately no "does it get bigger?" comparison: in the transition table the new values stand uncompressed, the old ones as
-- stored, so both can't be measured alike; and a shorter text can occupy more space if it compresses worse. Consequence: an
-- account above the limit can read and delete saved prompts but not change them until it lies below. Normal use doesn't reach it
-- (the largest account in production occupied 4.6 kB at the time of measuring).
--
-- Transition tables don't take a column list (`after update of outputs`), so it runs on every UPDATE of the table and finds the changed values itself.
--
-- Undo:
--   drop trigger if exists saved_prompts_account_ceiling_update on public.saved_prompts;
--   drop function if exists public.enforce_saved_prompts_bytes_on_update();
--
-- Repeatable: function by create or replace, the trigger is removed beforehand.

create or replace function public.enforce_saved_prompts_bytes_on_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  max_bytes bigint := tg_argv[0]::bigint;
  account uuid;
  used_bytes bigint;
begin
  for account in
    select distinct n.user_id
    from new_rows n
    join old_rows o on o.id = n.id
    where n.outputs is distinct from o.outputs
    order by n.user_id
  loop
    perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || account::text, 0));

    select coalesce(sum(pg_column_size(outputs)), 0)
    into used_bytes
    from public.saved_prompts
    where user_id = account;

    if used_bytes > max_bytes then
      raise exception 'Obergrenze des Kontos erreicht: % (% Bytes)', tg_table_name, max_bytes;
    end if;
  end loop;

  return null;
end;
$$;

-- Runs only from the trigger, must never be callable via RPC (like 0051).
revoke execute on function public.enforce_saved_prompts_bytes_on_update() from public, anon, authenticated;

drop trigger if exists saved_prompts_account_ceiling_update on public.saved_prompts;
create trigger saved_prompts_account_ceiling_update after update on public.saved_prompts
  referencing old table as old_rows new table as new_rows
  for each statement execute function public.enforce_saved_prompts_bytes_on_update('20971520');
