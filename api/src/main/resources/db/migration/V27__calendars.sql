-- REQ-AGD-006/007 (Q138, Q143, Q337): the calendars of the Google connection and the person's selection.
-- deleted_at follows the convention of synced mutable entities: a calendar removed in Google, or by a disconnection,
-- reaches devices as the same projection with deletedAt. A calendar added again is a new row.
CREATE TABLE calendars (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 id uuid NOT NULL,
 account_id uuid NOT NULL,
 external_id text NOT NULL CHECK(length(external_id) BETWEEN 1 AND 1024),
 name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 200),
 color text CHECK(color ~ '^#[0-9A-Fa-f]{6}$'),
 is_primary boolean NOT NULL,
 is_selected boolean NOT NULL,
 revision bigint NOT NULL CHECK(revision>0),
 deleted_at timestamptz,
 PRIMARY KEY(user_id,id),
 FOREIGN KEY(user_id,account_id) REFERENCES calendar_accounts(user_id,id)
);
CREATE UNIQUE INDEX calendars_external ON calendars(user_id,account_id,external_id) WHERE deleted_at IS NULL;
ALTER TABLE calendars ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendars FORCE ROW LEVEL SECURITY;
CREATE POLICY account_isolation ON calendars
 USING (user_id=nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id=nullif(current_setting('app.user_id',true),'')::uuid);
REVOKE ALL ON calendars FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON calendars TO ritmo_domain;
