-- REQ-GAM-011/011a: one account-owned reservation per logical day.
CREATE TABLE streak_protections (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 id uuid NOT NULL,
 day_key date NOT NULL,
 created_at timestamptz NOT NULL,
 released_at timestamptz,
 revision bigint NOT NULL CHECK (revision>0),
 PRIMARY KEY (user_id,id), UNIQUE (user_id,day_key)
);
ALTER TABLE streak_protections ENABLE ROW LEVEL SECURITY;
ALTER TABLE streak_protections FORCE ROW LEVEL SECURITY;
CREATE POLICY streak_protections_isolation ON streak_protections
 USING (user_id=nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id=nullif(current_setting('app.user_id',true),'')::uuid);
REVOKE ALL ON streak_protections FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON streak_protections TO ritmo_domain;
