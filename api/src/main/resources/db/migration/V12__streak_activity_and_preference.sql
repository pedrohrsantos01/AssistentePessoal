-- REQ-GAM-010/013. Keep the accepted logical day of the active completion independently of XP.
ALTER TABLE tasks ADD COLUMN completion_day_key date,
 ADD CONSTRAINT tasks_completion_day_check CHECK (completion_day_key IS NULL OR (status='done' AND completed_at IS NOT NULL));

-- Recover only the day of the exact historical completion that granted XP. The migration owner
-- crosses account boundaries for this one backfill, with an explicit user match in the join.
ALTER TABLE tasks NO FORCE ROW LEVEL SECURITY;
ALTER TABLE xp_events NO FORCE ROW LEVEL SECURITY;
ALTER TABLE xp_transitions NO FORCE ROW LEVEL SECURITY;
UPDATE tasks t SET completion_day_key=x.day_key
 FROM xp_events x WHERE x.user_id=t.user_id AND x.source_type='task_completion' AND x.source_id=t.id
 AND t.status='done' AND t.deleted_at IS NULL AND x.anchor_at=t.completed_at
 AND EXISTS (SELECT 1 FROM xp_transitions g WHERE g.user_id=t.user_id AND g.xp_event_id=x.id AND g.kind='grant' AND g.revision=t.revision);
ALTER TABLE xp_transitions FORCE ROW LEVEL SECURITY;
ALTER TABLE xp_events FORCE ROW LEVEL SECURITY;
ALTER TABLE tasks FORCE ROW LEVEL SECURITY;

ALTER TABLE users ADD COLUMN streaks_enabled boolean NOT NULL DEFAULT true;
GRANT SELECT(streaks_enabled), UPDATE(streaks_enabled) ON users TO ritmo_domain;
