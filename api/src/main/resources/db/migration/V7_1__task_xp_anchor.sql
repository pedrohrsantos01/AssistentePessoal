-- Slice 6 issue 03: anchor of the 24 h reversal window of a task grant (Q96, Q196). The window counts from the
-- client completed_at of the completion that produced the grant, not from a later re-completion, so the anchor
-- belongs to the grant itself. Habit grants have no reversal window and keep it null.
-- Numbered 7.1 so that V8 stays reserved for the series template (issues 07/08).
ALTER TABLE xp_events ADD COLUMN anchor_at timestamptz,
 ADD CONSTRAINT xp_events_anchor_check CHECK(
  (source_type='habit_log' AND anchor_at IS NULL) OR (source_type='task_completion' AND anchor_at IS NOT NULL));
