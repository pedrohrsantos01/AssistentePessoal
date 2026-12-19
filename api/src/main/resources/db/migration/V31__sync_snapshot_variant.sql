-- G265/Q345 (auditoria de 18/12/2026): a snapshot is reused while it is valid for the same account revision and
-- the same content variant (streams the client asked for). Rows written before this migration have no variant and
-- are never reused; they expire as before.
ALTER TABLE sync_snapshots ADD COLUMN variant text CHECK(variant ~ '^p?r?a?w?$');
