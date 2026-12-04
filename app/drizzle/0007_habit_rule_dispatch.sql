-- A transport retry must retain the original proposal even if its retry counter is reset.
ALTER TABLE sync_mutations ADD COLUMN rule_dispatched INTEGER NOT NULL DEFAULT 0 CHECK(rule_dispatched IN (0,1));
