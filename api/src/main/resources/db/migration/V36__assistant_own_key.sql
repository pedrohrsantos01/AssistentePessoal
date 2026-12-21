-- REQ-IA-019 / Q160 / Q183 (issue .scratch/assistente/05, spec/00 §13.5): the person's own AI provider key, one per account.
-- key_ciphertext is AES-256-GCM under RITMO_AI_CREDENTIAL_KEY with the key id prefix and the account id as associated data;
-- the key itself is never stored, returned or logged, and only key_last4 is shown. Without a row the server's provider
-- answers. Private to the server: never in the pull, the feed, a snapshot or the export. Deleting the account removes the row
-- at once (AccountDeleted), and the purge covers a failure there.
CREATE TABLE ai_provider_credentials (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 provider text NOT NULL CHECK(provider IN ('openrouter','openai','anthropic','deepseek')),
 model text NOT NULL CHECK(model ~ '^[A-Za-z0-9._:/@-]{1,150}$'),
 key_ciphertext bytea NOT NULL CHECK(length(key_ciphertext) BETWEEN 30 AND 1024),
 key_last4 text NOT NULL CHECK(char_length(key_last4)=4),
 created_at timestamptz NOT NULL,
 updated_at timestamptz NOT NULL
);
ALTER TABLE ai_provider_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_provider_credentials FORCE ROW LEVEL SECURITY;
CREATE POLICY account_isolation ON ai_provider_credentials
 USING (user_id=nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id=nullif(current_setting('app.user_id',true),'')::uuid);
REVOKE ALL ON ai_provider_credentials FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE,DELETE ON ai_provider_credentials TO ritmo_domain;
