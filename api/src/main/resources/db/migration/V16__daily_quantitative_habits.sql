-- REQ-HAB-005 / Q127–Q129. Existing binary habits retain their daily rule.
ALTER TABLE habits DROP CONSTRAINT habits_type_check,
 ADD COLUMN unit text,
 ADD CONSTRAINT habits_type_check CHECK (type IN ('binary','quantitative')),
 ADD CONSTRAINT habits_unit_check CHECK (
   (type='binary' AND unit IS NULL) OR
   (type='quantitative' AND unit IS NOT NULL AND char_length(btrim(unit)) BETWEEN 1 AND 20)
 );

CREATE TABLE habit_rules (
 user_id uuid NOT NULL, id uuid NOT NULL, habit_id uuid NOT NULL, schedule_kind text NOT NULL CHECK (schedule_kind='daily'),
 target_amount numeric(12,3) NOT NULL CHECK (target_amount>0),
 proposed_at timestamptz NOT NULL, accepted_at timestamptz NOT NULL, effective_day_key date NOT NULL,
 revision bigint NOT NULL CHECK (revision>0),
 PRIMARY KEY (user_id,id), UNIQUE (user_id,habit_id,effective_day_key),
 FOREIGN KEY (user_id,habit_id) REFERENCES habits(user_id,id) ON DELETE CASCADE
);
CREATE TABLE habit_contributions (
 user_id uuid NOT NULL, id uuid NOT NULL, habit_id uuid NOT NULL, day_key date NOT NULL,
 amount numeric(12,3) NOT NULL CHECK (amount>0), occurred_at timestamptz NOT NULL, reverted_at timestamptz,
 revision bigint NOT NULL CHECK (revision>0),
 PRIMARY KEY (user_id,id),
 FOREIGN KEY (user_id,habit_id,day_key) REFERENCES habit_day_states(user_id,habit_id,day_key) ON DELETE CASCADE
);
CREATE INDEX habit_contributions_day ON habit_contributions(user_id,habit_id,day_key);

DO $policy$
DECLARE name text;
BEGIN
 FOREACH name IN ARRAY ARRAY['habit_rules','habit_contributions']
 LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',name);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',name);
  EXECUTE format('CREATE POLICY account_isolation ON %I USING (user_id = nullif(current_setting(''app.user_id'', true), '''')::uuid) WITH CHECK (user_id = nullif(current_setting(''app.user_id'', true), '''')::uuid)',name);
 END LOOP;
END $policy$;
GRANT SELECT,INSERT ON habit_rules,habit_contributions TO ritmo_domain;
GRANT UPDATE(reverted_at,revision) ON habit_contributions TO ritmo_domain;
