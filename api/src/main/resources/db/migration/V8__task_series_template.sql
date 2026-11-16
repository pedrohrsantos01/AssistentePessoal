-- Slice 6, issues 07/08: template fields of a task series (Q193) and the withdrawn successor (Q195).
-- specs/00 section 13.1. Additive only; V7 created task_series before any series command was accepted, so the
-- table is empty when this runs and template_title can be required at once.
ALTER TABLE task_series
 ADD COLUMN template_title text,
 ADD COLUMN template_notes text CHECK(length(template_notes)<=5000),
 ADD COLUMN template_priority text NOT NULL DEFAULT 'none' CHECK(template_priority IN ('none','low','medium','high')),
 ADD COLUMN template_tag_ids uuid[] NOT NULL DEFAULT '{}' CHECK(cardinality(template_tag_ids)<=20),
 ADD COLUMN template_due_time time CHECK(extract(second from template_due_time)=0),
 ADD COLUMN template_subtasks jsonb NOT NULL DEFAULT '[]'::jsonb
  CHECK(jsonb_typeof(template_subtasks)='array' AND jsonb_array_length(template_subtasks)<=50);
ALTER TABLE task_series ALTER COLUMN template_title SET NOT NULL;
ALTER TABLE task_series ADD CONSTRAINT task_series_template_title CHECK(length(template_title) BETWEEN 1 AND 500);
-- Q195 (issue 08): the successor withdrawn by undoing the previous completion; no tombstone, restorable.
ALTER TABLE tasks ADD COLUMN withdrawn_at timestamptz;
-- The UNIQUE (user_id,series_id,series_position) index of V7 already serves the occurrence lookups.
CREATE INDEX task_series_revision ON task_series(user_id,revision);
