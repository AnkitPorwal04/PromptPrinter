-- PromptPrinter — only the server writes own API keys now
--
-- 0015 gave authenticated insert, update and delete on the whole table user_api_keys, 0030 additionally update (is_active). The
-- route api/settings/api-key demands the second factor (AAL2, if the account has one) before every write and tests a new key
-- with a call at the provider. Through the Data API both could be bypassed: with a session without second factor set base_url of
-- a custom key to a foreign host (the ciphertext stays valid, the next chat turn sends the decrypted key there), delete or switch a key.
--
-- After this only the server writes: the route with the service-role key and explicit user_id, switched through
-- set_active_byok_provider_for (0059). Reading stays as in 0020 and 0030 (column list without encrypted_key).
--
-- Order: first ship the code that writes this way, then this migration. The code before it writes with the session and would fail without these rights.
--
-- Undo:
--   grant insert, update, delete on public.user_api_keys to authenticated;
--   and re-create set_active_byok_provider from 0030 and 0046.

revoke insert, update, delete on public.user_api_keys from authenticated;
-- The column right from 0030 is already taken along by the REVOKE on the table; explicit here, so it is clear when reading this file alone.
revoke update (is_active) on public.user_api_keys from authenticated;

-- The version from 0030 ran with the caller's session and needed exactly these rights. Without them it does nothing any more, the route calls set_active_byok_provider_for.
drop function if exists public.set_active_byok_provider(text);
