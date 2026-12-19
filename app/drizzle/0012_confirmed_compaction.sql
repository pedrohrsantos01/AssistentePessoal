-- G267/Q347: an operation confirmed more than 90 days ago becomes a minimal record (id + hash); rejected and pending ones stay whole.
ALTER TABLE sync_mutations ADD COLUMN operation_hash TEXT CHECK(operation_hash IS NULL OR (length(operation_hash)=64 AND operation_hash NOT GLOB '*[^0-9a-f]*'));
--> statement-breakpoint
ALTER TABLE sync_mutations ADD COLUMN acknowledged_at TEXT;
--> statement-breakpoint
UPDATE sync_mutations SET acknowledged_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE status='acknowledged';
--> statement-breakpoint
CREATE INDEX acknowledged_operations ON sync_mutations(account_id,acknowledged_at) WHERE status='acknowledged';
--> statement-breakpoint
CREATE TABLE sync_compacted_operations (
 account_id TEXT NOT NULL REFERENCES account_storage(account_id), operation_id TEXT NOT NULL,
 operation_hash TEXT NOT NULL CHECK(length(operation_hash)=64 AND operation_hash NOT GLOB '*[^0-9a-f]*'),
 PRIMARY KEY(account_id,operation_id)
);
--> statement-breakpoint
CREATE TRIGGER sync_mutations_compacted_id BEFORE INSERT ON sync_mutations
 WHEN EXISTS(SELECT 1 FROM sync_compacted_operations WHERE account_id=NEW.account_id AND operation_id=NEW.operation_id)
 BEGIN SELECT RAISE(ABORT,'operation_id_compacted'); END;
