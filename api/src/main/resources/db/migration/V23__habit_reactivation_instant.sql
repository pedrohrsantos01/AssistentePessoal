-- REQ-HAB-007 / Q304 / Q317 / Q318: a reactivation keeps archived_at and records its own client instant (only the last one, Q309).
-- Archived means archived_at after reactivated_at, or never reactivated. Habits reactivated before this column keep it null.
ALTER TABLE habits ADD COLUMN reactivated_at timestamptz;
-- Q134: titles are unique only among active, non-archived habits.
DROP INDEX habits_active_title;
CREATE UNIQUE INDEX habits_active_title ON habits(user_id,title_key)
    WHERE deleted_at IS NULL AND NOT (archived_at IS NOT NULL AND (reactivated_at IS NULL OR archived_at>reactivated_at));
