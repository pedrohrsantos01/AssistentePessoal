-- REQ-IA-013 / REQ-IA-023 (issue .scratch/assistente/08): the consent names every provider that may receive a request. The
-- fallback the person saw is recorded beside the provider and is set and cleared with it; null when none was shown.
ALTER TABLE users ADD COLUMN ai_consent_fallback text,
 ADD CONSTRAINT users_ai_consent_fallback_id CHECK(ai_consent_fallback IS NULL OR ai_consent_fallback ~ '^[a-z][a-z0-9_-]{0,39}$'),
 ADD CONSTRAINT users_ai_consent_fallback_needs_provider CHECK(ai_consent_fallback IS NULL OR ai_consent_provider IS NOT NULL);
GRANT SELECT(ai_consent_fallback), UPDATE(ai_consent_fallback) ON users TO ritmo_domain;
