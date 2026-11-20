-- Slice 6, issue 11 / Q243 (20/11/2026): why a task series stopped generating. series.split records 'split' (Q242:
-- the split is an edit of the successor, so undoing the previous completion is refused); series.end records 'ended'.
-- specs/00 section 13.1. Series ended before V9 keep null: no safe source tells a split from an end.
ALTER TABLE task_series ADD COLUMN end_reason text CHECK(end_reason IN ('split','ended')),
 ADD CONSTRAINT task_series_end_reason_ended CHECK(end_reason IS NULL OR ended_at IS NOT NULL);
