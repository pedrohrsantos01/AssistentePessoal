-- Auditoria de 18/12/2026: the refresh looks events up by (user_id, external_id) across the account's calendars
-- (event moved between calendars, cancelled twin). The V28 unique index starts with calendar_id, so that lookup
-- scanned every live event of the account once per received event. This index serves it directly.
CREATE INDEX calendar_events_by_external ON calendar_events(user_id,external_id) WHERE deleted_at IS NULL;
