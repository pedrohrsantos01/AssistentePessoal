-- REQ-HAB-009 / Q135 / Q295: the record of each habit, derived by the server in the unit of the rule in force.
CREATE TABLE habit_streaks (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 habit_id uuid NOT NULL,
 longest_streak integer NOT NULL CHECK (longest_streak>=0),
 revision bigint NOT NULL CHECK (revision>0),
 PRIMARY KEY (user_id,habit_id),
 FOREIGN KEY (user_id,habit_id) REFERENCES habits(user_id,id)
);
ALTER TABLE habit_streaks ENABLE ROW LEVEL SECURITY;
ALTER TABLE habit_streaks FORCE ROW LEVEL SECURITY;
CREATE POLICY habit_streaks_isolation ON habit_streaks
 USING (user_id=nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id=nullif(current_setting('app.user_id',true),'')::uuid);
REVOKE ALL ON habit_streaks FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON habit_streaks TO ritmo_domain;
