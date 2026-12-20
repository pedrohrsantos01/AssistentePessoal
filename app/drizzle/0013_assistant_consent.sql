-- REQ-IA-013 / Q185 (spec/06 §8): a revocation of the AI consent made on this device, valid here at once and sent to
-- PUT /me/consents when the network returns. The row leaves when the server confirms it; nothing else is kept.
CREATE TABLE assistant_consent_revocation (
 account_id TEXT PRIMARY KEY NOT NULL REFERENCES account_storage(account_id),
 revoked_at TEXT NOT NULL
);
