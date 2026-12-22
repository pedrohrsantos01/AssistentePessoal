-- REQ-IA-009 / Q187 (spec/05 §3): this account already read, on this device, that the voice goes to Google when there is no
-- speech model installed. Private to the device; nothing about what was said is kept.
CREATE TABLE voice_online_notice (
 account_id TEXT PRIMARY KEY NOT NULL REFERENCES account_storage(account_id),
 accepted_at TEXT NOT NULL
);
