-- REQ-AGD-001/001b/005a (Q140, Q142, Q181, Q334, Q335): the Google connection of an account.
-- The refresh token is AES-256-GCM ciphertext with a key id prefix; it, sync_token and the watch channel never leave the server.
-- One live connection per account (Q335); a disconnected row keeps deleted_at so a reconnection starts as a new row.
CREATE TABLE calendar_accounts (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 id uuid NOT NULL,
 provider text NOT NULL CHECK(provider IN ('google')),
 external_account_id text NOT NULL CHECK(length(external_account_id) BETWEEN 1 AND 254),
 refresh_token_ciphertext bytea,
 scopes text[] NOT NULL,
 status text NOT NULL CHECK(status IN ('active','disconnected','error')),
 sync_token text,
 watch_channel_id text,
 watch_channel_token_hash bytea,
 watch_expires_at timestamptz,
 revision bigint NOT NULL CHECK(revision>0),
 created_at timestamptz NOT NULL,
 updated_at timestamptz NOT NULL,
 deleted_at timestamptz,
 PRIMARY KEY(user_id,id),
 -- A deleted connection holds no secret: disconnecting destroys the token with the row's life.
 CHECK(deleted_at IS NULL OR (refresh_token_ciphertext IS NULL AND sync_token IS NULL AND watch_channel_id IS NULL AND watch_channel_token_hash IS NULL)),
 CHECK(deleted_at IS NOT NULL OR refresh_token_ciphertext IS NOT NULL)
);
CREATE UNIQUE INDEX calendar_accounts_external ON calendar_accounts(user_id,provider,external_account_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX calendar_accounts_single ON calendar_accounts(user_id) WHERE deleted_at IS NULL;
ALTER TABLE calendar_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_accounts FORCE ROW LEVEL SECURITY;
CREATE POLICY account_isolation ON calendar_accounts
 USING (user_id=nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id=nullif(current_setting('app.user_id',true),'')::uuid);
REVOKE ALL ON calendar_accounts FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON calendar_accounts TO ritmo_domain;
