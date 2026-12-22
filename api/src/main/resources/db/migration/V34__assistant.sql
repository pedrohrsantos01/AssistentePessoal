-- spec/05, spec/00 §6/§13.5/§13.6, spec/13 §24 (issue .scratch/assistente/02): the text assistant on the server.
-- REQ-IA-013 / Q157 / Q184 / Q185: the AI consent and the effective provider it was given to, set and cleared together by
-- PUT /api/v1/me/consents with the server's clock. ai_provider_credentials (BYOK) arrives with issue 05.
ALTER TABLE users ADD COLUMN ai_consent_at timestamptz,
 ADD COLUMN ai_consent_provider text,
 ADD CONSTRAINT users_ai_consent_paired CHECK((ai_consent_at IS NULL)=(ai_consent_provider IS NULL)),
 ADD CONSTRAINT users_ai_consent_provider_id CHECK(ai_consent_provider IS NULL OR ai_consent_provider ~ '^[a-z][a-z0-9_-]{0,39}$');
GRANT SELECT(ai_consent_at,ai_consent_provider), UPDATE(ai_consent_at,ai_consent_provider) ON users TO ritmo_domain;

-- REQ-IA-004a / Q155 / G275 / G280: the private audit trail, one row per proposal of /ai/interpret (clarify candidates
-- included) and one per tool call the server discarded. id = the request id (conversation_id, the Idempotency-Key) with
-- its last two hex digits replaced by proposal_index: 0-14 for proposals and candidates (the ids the app receives),
-- 128-255 for discarded calls, which the app never sees. Never in the pull, the feed, a snapshot or the export.
-- Usage (tokens and latency) is the whole request's, repeated on each of its rows: aggregate by conversation_id.
-- Retention (G280): transcript and tool_args become null after 90 days; time, cost and outcome stay.
CREATE TABLE assistant_actions (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 id uuid NOT NULL,
 conversation_id uuid NOT NULL,
 proposal_index smallint NOT NULL CHECK(proposal_index BETWEEN 0 AND 255),
 input_mode text NOT NULL CHECK(input_mode IN ('text','voice')),
 transcript text CHECK(char_length(transcript) BETWEEN 1 AND 2000),
 tool_name text NOT NULL CHECK(tool_name ~ '^[A-Za-z0-9_.-]{1,64}$'),
 tool_args jsonb,
 status text NOT NULL CHECK(status IN ('proposed','confirmed','executed','rejected','reverted','failed')),
 entity_type text CHECK(entity_type IN ('task','habit','habitContribution')),
 entity_id uuid,
 error text CHECK(error ~ '^[a-z][a-z0-9_]{0,63}$'),
 provider text NOT NULL CHECK(provider ~ '^[a-z][a-z0-9_-]{0,39}$'),
 model text NOT NULL CHECK(length(model) BETWEEN 1 AND 200),
 tokens_in integer NOT NULL CHECK(tokens_in>=0),
 tokens_out integer NOT NULL CHECK(tokens_out>=0),
 latency_ms integer NOT NULL CHECK(latency_ms>=0),
 tap_to_saved_ms integer CHECK(tap_to_saved_ms BETWEEN 0 AND 3600000),
 created_at timestamptz NOT NULL,
 updated_at timestamptz NOT NULL,
 PRIMARY KEY(user_id,id),
 CHECK((entity_type IS NULL)=(entity_id IS NULL))
);
CREATE INDEX assistant_actions_retention ON assistant_actions(user_id,created_at) WHERE transcript IS NOT NULL OR tool_args IS NOT NULL;

-- REQ-IA-015 / Q156 / Q182: requests per logical day of the profile with the server's provider (limit 50, configurable).
CREATE TABLE ai_usage_quota (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 period_day_key date NOT NULL,
 requests_count integer NOT NULL CHECK(requests_count>=0),
 tokens_total bigint NOT NULL CHECK(tokens_total>=0),
 updated_at timestamptz NOT NULL,
 PRIMARY KEY(user_id,period_day_key)
);

-- spec/13 §24: the Idempotency-Key of /ai/interpret. The same key with the same body answers the stored response without
-- calling the model or spending quota; another body is 409. Errors are never stored. Same 90-day retention as above.
CREATE TABLE ai_interpret_requests (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 id uuid NOT NULL,
 payload_hash bytea NOT NULL CHECK(length(payload_hash)=32),
 response jsonb NOT NULL,
 created_at timestamptz NOT NULL,
 PRIMARY KEY(user_id,id)
);
CREATE INDEX ai_interpret_requests_retention ON ai_interpret_requests(user_id,created_at);

ALTER TABLE assistant_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_actions FORCE ROW LEVEL SECURITY;
CREATE POLICY account_isolation ON assistant_actions
 USING (user_id=nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id=nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE ai_usage_quota ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_usage_quota FORCE ROW LEVEL SECURITY;
CREATE POLICY account_isolation ON ai_usage_quota
 USING (user_id=nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id=nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE ai_interpret_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_interpret_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY account_isolation ON ai_interpret_requests
 USING (user_id=nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id=nullif(current_setting('app.user_id',true),'')::uuid);
REVOKE ALL ON assistant_actions,ai_usage_quota,ai_interpret_requests FROM PUBLIC;
-- DELETE: the account purge (Q350) and the 90-day expiry of the idempotency record.
GRANT SELECT,INSERT,UPDATE,DELETE ON assistant_actions,ai_usage_quota,ai_interpret_requests TO ritmo_domain;
