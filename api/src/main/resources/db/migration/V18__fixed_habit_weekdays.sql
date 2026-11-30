-- Fixed weekdays are ISO values, evaluated by the accepted rule of the destination day.
ALTER TABLE habits DROP CONSTRAINT habits_schedule_kind_check,
 ADD CONSTRAINT habits_schedule_kind_check CHECK (schedule_kind IN ('daily','weekdays'));
ALTER TABLE habit_rules DROP CONSTRAINT habit_rules_schedule_kind_check,
 ALTER COLUMN target_amount DROP NOT NULL,
 ADD COLUMN weekdays integer[],
 ADD CONSTRAINT habit_rules_schedule_check CHECK (
  (schedule_kind='daily' AND weekdays IS NULL) OR
  (schedule_kind='weekdays' AND target_amount IS NULL AND weekdays IS NOT NULL
   AND cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ ARRAY[1,2,3,4,5,6,7]
   AND array_position(weekdays,NULL) IS NULL)
 );
