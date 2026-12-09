-- Binary habits N times per logical week (Monday to Sunday), N from 1 to 6 (Q286).
ALTER TABLE habits DROP CONSTRAINT habits_schedule_kind_check,
 ADD CONSTRAINT habits_schedule_kind_check CHECK (
  schedule_kind IN ('daily','weekdays') OR (schedule_kind IN ('interval','times_per_week') AND type='binary')
 );
ALTER TABLE habit_rules DROP CONSTRAINT habit_rules_schedule_check,
 ADD COLUMN times_per_week integer,
 ADD CONSTRAINT habit_rules_schedule_check CHECK (
  (schedule_kind='daily' AND weekdays IS NULL AND interval_days IS NULL AND times_per_week IS NULL) OR
  (schedule_kind='weekdays' AND target_amount IS NULL AND interval_days IS NULL AND times_per_week IS NULL
   AND weekdays IS NOT NULL AND cardinality(weekdays) BETWEEN 1 AND 7
   AND weekdays <@ ARRAY[1,2,3,4,5,6,7] AND array_position(weekdays,NULL) IS NULL) OR
  (schedule_kind='interval' AND target_amount IS NULL AND weekdays IS NULL AND times_per_week IS NULL
   AND interval_days IS NOT NULL AND interval_days BETWEEN 2 AND 365) OR
  (schedule_kind='times_per_week' AND target_amount IS NULL AND weekdays IS NULL AND interval_days IS NULL
   AND times_per_week IS NOT NULL AND times_per_week BETWEEN 1 AND 6)
 );
