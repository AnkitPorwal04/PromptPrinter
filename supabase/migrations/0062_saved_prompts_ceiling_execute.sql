-- PromptPrinter — the byte limit on changing saved prompts plans every call anew
-- Run AFTER 0061_saved_prompt_versions.sql. No code needs this migration, and it needs no code.
--
-- enforce_saved_prompts_bytes_on_update() (trigger from 0058) finds the accounts whose outputs an UPDATE changed, with a join of
-- the transition tables new_rows and old_rows. plpgsql keeps a fixed query per connection with the plan of its first call,
-- planned with that call's row counts. If that changed one row, the kept plan joins 5,000 changed rows row by row too, and an
-- update over 5,000 prompts takes a multiple (in a PGlite rebuild 7 to 30 s instead of under 0.6 s) and can run into the Data
-- API's time limit. EXECUTE plans every call with the real numbers, like log_saved_prompt_versions() from 0061.
--
-- Otherwise everything holds as in 0058: the same lock per account before counting (key as 0051), the same sum (pg_column_size),
-- the same message (P0001), security invoker, search_path empty, callable via RPC by nobody. The trigger stays as it is: create
-- or replace keeps the function it points to, and plpgsql translates the new version on the next call, an already kept plan of the old one drops out.
--
-- Undo: create the function from 0058 again (create or replace), the trigger stays.
--
-- Repeatable: create or replace, the revoke may run several times.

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
  for account in execute $sql$
    select distinct n.user_id
    from new_rows n
    join old_rows o on o.id = n.id
    where n.outputs is distinct from o.outputs
    order by n.user_id
  $sql$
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
