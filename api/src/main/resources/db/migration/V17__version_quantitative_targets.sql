-- Preserve each accepted proposal, including proposals with the same effective day.
ALTER TABLE habit_rules
 DROP CONSTRAINT habit_rules_user_id_habit_id_effective_day_key_key,
 ADD CONSTRAINT habit_rules_effective_revision_key UNIQUE(user_id,habit_id,effective_day_key,revision);
