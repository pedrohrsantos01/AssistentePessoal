-- REQ-HAB-012 / Q133 / Q310: negative habits are always daily and record `resisted` or `relapse` on a day, exclusively.
ALTER TABLE habits DROP CONSTRAINT habits_type_check, DROP CONSTRAINT habits_unit_check,
 ADD CONSTRAINT habits_type_check CHECK (type IN ('binary','quantitative','negative')),
 ADD CONSTRAINT habits_unit_check CHECK (
   (type<>'quantitative' AND unit IS NULL) OR
   (type='quantitative' AND unit IS NOT NULL AND char_length(btrim(unit)) BETWEEN 1 AND 20)
 ),
 ADD CONSTRAINT habits_negative_daily_check CHECK (type<>'negative' OR schedule_kind='daily');
-- The explicit record in force on a negative habit's day; null without one and for the other types.
ALTER TABLE habit_day_states ADD COLUMN status text,
 ADD CONSTRAINT habit_day_states_status_check CHECK (status IS NULL OR (status IN ('resisted','relapse') AND done=(status='resisted')));
-- Each accepted record stays as a fact of the same day, like the marks of a binary habit.
ALTER TABLE habit_binary_facts DROP CONSTRAINT habit_binary_facts_kind_check,
 ADD CONSTRAINT habit_binary_facts_kind_check CHECK (kind IN ('mark','unmark','resisted','relapse'));
