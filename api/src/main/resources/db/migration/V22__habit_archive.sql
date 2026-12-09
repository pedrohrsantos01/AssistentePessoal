-- REQ-HAB-007 / Q134 / Q301: archived habits keep their history; a reactivation starts a new series on its logical day.
ALTER TABLE habits ADD COLUMN archived_at timestamptz, ADD COLUMN series_start_day_key date;
-- Q134: titles are unique only among active, non-archived habits.
DROP INDEX habits_active_title;
CREATE UNIQUE INDEX habits_active_title ON habits(user_id,title_key) WHERE deleted_at IS NULL AND archived_at IS NULL;
