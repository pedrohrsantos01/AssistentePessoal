-- REQ-AGD-004/004a (Q141; Agenda issue 08, Pedro 16/12/2026): Google watches the events of one calendar per channel
-- (events.watch), so the push channel moves from calendar_accounts to calendars: one channel per selected calendar.
-- watch_resource_id is what Google asks, with the channel id, to stop a channel. The channel secret is kept only as its
-- SHA-256. Like the refresh token, the channel never leaves the server (no pull, no snapshot).
ALTER TABLE calendar_accounts DROP COLUMN watch_channel_id, DROP COLUMN watch_channel_token_hash, DROP COLUMN watch_expires_at;
-- Dropping the columns dropped the V26 check that named them; a deleted connection still holds no secret.
ALTER TABLE calendar_accounts ADD CONSTRAINT calendar_accounts_deleted_without_secret
 CHECK(deleted_at IS NULL OR (refresh_token_ciphertext IS NULL AND sync_token IS NULL));

-- The channel id is the account id and 16 random bytes in base64url (43 characters), so a notification finds its
-- account, and RLS, before reading anything.
ALTER TABLE calendars
 ADD COLUMN watch_channel_id text CHECK(watch_channel_id ~ '^[A-Za-z0-9_-]{43}$'),
 ADD COLUMN watch_resource_id text CHECK(length(watch_resource_id) BETWEEN 1 AND 1024),
 ADD COLUMN watch_channel_token_hash bytea CHECK(length(watch_channel_token_hash)=32),
 ADD COLUMN watch_expires_at timestamptz,
 ADD CONSTRAINT calendars_watch_whole CHECK(
  (watch_channel_id IS NULL)=(watch_resource_id IS NULL) AND (watch_channel_id IS NULL)=(watch_channel_token_hash IS NULL)
  AND (watch_channel_id IS NULL)=(watch_expires_at IS NULL)),
 ADD CONSTRAINT calendars_deleted_without_watch CHECK(deleted_at IS NULL OR watch_channel_id IS NULL);
CREATE UNIQUE INDEX calendars_watch ON calendars(user_id,watch_channel_id) WHERE watch_channel_id IS NOT NULL;
