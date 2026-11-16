-- Slice 6 (tasks): kinds task, taskSeries and tag; xpBudget keyed by day and module (spec/00 §13.7, spec/06 §8).
-- SQLite cannot alter a CHECK: rebuild, copying every row unchanged except the budget key.

CREATE TABLE canonical_entities_0001 (
 account_id TEXT NOT NULL REFERENCES account_storage(account_id),
 kind TEXT NOT NULL CHECK(kind IN ('profile','habit','habitDay','xpGrant','xpDecision','xpTransition','xpBudget','task','taskSeries','tag','tombstone')),
 entity_key TEXT NOT NULL, revision TEXT NOT NULL,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 PRIMARY KEY(account_id,kind,entity_key),
 CHECK(revision NOT GLOB '*[^0-9]*' AND length(revision) BETWEEN 1 AND 19),
 CHECK(revision='0' OR substr(revision,1,1)<>'0'),
 CHECK(length(revision)<19 OR revision<='9223372036854775807')
);
--> statement-breakpoint
INSERT INTO canonical_entities_0001(account_id,kind,entity_key,revision,payload)
 SELECT account_id,kind,
  CASE WHEN kind='xpBudget' THEN entity_key||':'||coalesce(json_extract(payload,'$.value.module'),'habits') ELSE entity_key END,
  revision,payload FROM canonical_entities;
--> statement-breakpoint
DROP TABLE canonical_entities;
--> statement-breakpoint
ALTER TABLE canonical_entities_0001 RENAME TO canonical_entities;
--> statement-breakpoint
UPDATE snapshot_staging SET entity_key=entity_key||':'||coalesce(json_extract(payload,'$.value.module'),'habits')
 WHERE kind='xpBudget' AND entity_key NOT LIKE '%:%';
--> statement-breakpoint
CREATE TABLE projected_views_0001 (
 account_id TEXT NOT NULL REFERENCES account_storage(account_id), kind TEXT NOT NULL CHECK(kind IN ('habit','xp','task','tag')),
 entity_key TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)), PRIMARY KEY(account_id,kind,entity_key)
);
--> statement-breakpoint
INSERT INTO projected_views_0001(account_id,kind,entity_key,payload) SELECT account_id,kind,entity_key,payload FROM projected_views;
--> statement-breakpoint
DROP TABLE projected_views;
--> statement-breakpoint
ALTER TABLE projected_views_0001 RENAME TO projected_views;
