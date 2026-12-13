-- REQ-HAB-007 / Q130 / Q323-Q326: the type and unit of a habit without any record can be corrected.
-- type_corrected_at is the client instant of the last correction, type_revision its accepted revision and
-- type_start_day_key its logical day of acceptance. The three are null on a habit that was never corrected.
ALTER TABLE habits ADD COLUMN type_corrected_at timestamptz, ADD COLUMN type_revision bigint, ADD COLUMN type_start_day_key date,
 ADD CONSTRAINT habits_type_correction_check CHECK (
   num_nulls(type_corrected_at,type_revision,type_start_day_key) IN (0,3) AND (type_revision IS NULL OR type_revision>0)
 );
-- Q325: the record, in days, that a corrected negative habit had already reached. It never leaves the server on its own.
ALTER TABLE habit_streaks ADD COLUMN kept_days integer NOT NULL DEFAULT 0 CHECK (kept_days>=0);
