-- Runs at local start (supabase start) BEFORE the migrations and aligns the default rights with production.
--
-- The difference, measured against the production database: in production objects that `postgres` creates in the public schema
-- get NO automatic rights for anon and authenticated (pg_default_acl there: tables only for postgres and service_role). Exactly
-- therefore 0002_grant_table_privileges exists, and the rule "give new tables policy + grant". The local stack, by contrast, grants arwd to anon and authenticated by itself.
--
-- Consequence without this file: a forgotten GRANT in a migration would never show locally (everything is allowed, the RLS policy
-- alone decides) and would lead to "permission denied" in production. A smoke test against the local stack would then be blind to exactly the class of error it should catch.
--
-- The per-table rights that the migrations grant explicitly stay untouched: here only the default for objects created in future is revoked.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated;
