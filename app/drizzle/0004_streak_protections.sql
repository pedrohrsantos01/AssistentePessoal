-- Allow the server-owned entity in existing account projections and remember the last complete coverage window.
CREATE TABLE canonical_entities_0004 (
 account_id TEXT NOT NULL REFERENCES account_storage(account_id),
 kind TEXT NOT NULL CHECK(kind IN ('profile','habit','habitDay','xpGrant','xpDecision','xpTransition','xpBudget','task','taskSeries','tag','tombstone','streakProtection')),
 entity_key TEXT NOT NULL, revision TEXT NOT NULL,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 PRIMARY KEY(account_id,kind,entity_key),
 CHECK(revision NOT GLOB '*[^0-9]*' AND length(revision) BETWEEN 1 AND 19),
 CHECK(revision='0' OR substr(revision,1,1)<>'0'),
 CHECK(length(revision)<19 OR revision<='9223372036854775807')
);
--> statement-breakpoint
INSERT INTO canonical_entities_0004(account_id,kind,entity_key,revision,payload)
 SELECT account_id,kind,entity_key,revision,payload FROM canonical_entities;
--> statement-breakpoint
DROP TABLE canonical_entities;
--> statement-breakpoint
ALTER TABLE canonical_entities_0004 RENAME TO canonical_entities;
--> statement-breakpoint
ALTER TABLE sync_state ADD COLUMN streak_protections_through TEXT;
