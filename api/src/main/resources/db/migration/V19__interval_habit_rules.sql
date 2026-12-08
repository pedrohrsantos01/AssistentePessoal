-- Interval days are counted from the accepted rule's effective logical day.
ALTER TABLE habits DROP CONSTRAINT habits_schedule_kind_check,
 ADD CONSTRAINT habits_schedule_kind_check CHECK (
  schedule_kind IN ('daily','weekdays') OR (schedule_kind='interval' AND type='binary')
 );
ALTER TABLE habit_rules DROP CONSTRAINT habit_rules_schedule_check,
 ADD COLUMN interval_days integer,
 ADD CONSTRAINT habit_rules_schedule_check CHECK (
  (schedule_kind='daily' AND weekdays IS NULL AND interval_days IS NULL) OR
  (schedule_kind='weekdays' AND target_amount IS NULL AND interval_days IS NULL
   AND weekdays IS NOT NULL AND cardinality(weekdays) BETWEEN 1 AND 7
   AND weekdays <@ ARRAY[1,2,3,4,5,6,7] AND array_position(weekdays,NULL) IS NULL) OR
  (schedule_kind='interval' AND target_amount IS NULL AND weekdays IS NULL
   AND interval_days IS NOT NULL AND interval_days BETWEEN 2 AND 365)
 );
