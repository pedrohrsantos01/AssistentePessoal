-- Slice 6 (tasks) foundation: specs/00 section 13.1, Q94, Q101, Q108, Q113, Q177, Q201.
-- Additive only: V1-V6 stay untouched. Series template fields and tasks.withdrawn_at belong to V8 (Q193, Q195).
CREATE TABLE task_series (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, id uuid NOT NULL,
 rrule text NOT NULL CHECK(length(rrule) BETWEEN 1 AND 500), anchor_date date NOT NULL,
 until_date date, count integer CHECK(count>=1), ended_at timestamptz,
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, deleted_at timestamptz,
 revision bigint NOT NULL CHECK(revision>0), PRIMARY KEY(user_id,id),
 CHECK(num_nonnulls(until_date,count)<=1)
);
CREATE TABLE tasks (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, id uuid NOT NULL,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 500),
 notes text CHECK(length(notes)<=5000),
 status text NOT NULL DEFAULT 'todo' CHECK(status IN ('todo','doing','done','canceled','skipped')),
 priority text NOT NULL DEFAULT 'none' CHECK(priority IN ('none','low','medium','high')),
 due_date date, due_at timestamptz, parent_id uuid, series_id uuid,
 series_position integer CHECK(series_position>=1),
 generated_untouched boolean NOT NULL DEFAULT false, reminder_enabled boolean NOT NULL DEFAULT true,
 completed_at timestamptz, sort_order integer NOT NULL DEFAULT 0 CHECK(sort_order BETWEEN 0 AND 1000000),
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, deleted_at timestamptz,
 revision bigint NOT NULL CHECK(revision>0), PRIMARY KEY(user_id,id),
 FOREIGN KEY(user_id,parent_id) REFERENCES tasks(user_id,id) ON DELETE CASCADE,
 FOREIGN KEY(user_id,series_id) REFERENCES task_series(user_id,id) ON DELETE CASCADE,
 -- Q101: a consumed position is never reused, not even after deletion.
 UNIQUE(user_id,series_id,series_position),
 CHECK(num_nonnulls(due_date,due_at)<=1),
 CHECK(num_nonnulls(series_id,series_position) IN (0,2)),
 CHECK(parent_id IS NULL OR (due_date IS NULL AND due_at IS NULL AND series_id IS NULL)),
 CHECK(parent_id IS NULL OR parent_id<>id)
);
CREATE TABLE tags (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, id uuid NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 40), name_key text NOT NULL,
 color text CHECK(length(color) BETWEEN 1 AND 64),
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, deleted_at timestamptz,
 revision bigint NOT NULL CHECK(revision>0), PRIMARY KEY(user_id,id)
);
-- Q201: unique among active tags by the habits title_key normalization (computed by the server, like habits.title_key).
CREATE UNIQUE INDEX tags_active_name ON tags(user_id,name_key) WHERE deleted_at IS NULL;
CREATE TABLE task_tags (
 user_id uuid NOT NULL, task_id uuid NOT NULL, tag_id uuid NOT NULL,
 PRIMARY KEY(user_id,task_id,tag_id),
 FOREIGN KEY(user_id,task_id) REFERENCES tasks(user_id,id) ON DELETE CASCADE,
 FOREIGN KEY(user_id,tag_id) REFERENCES tags(user_id,id) ON DELETE CASCADE
);
CREATE INDEX tasks_due ON tasks(user_id,status,due_at);
CREATE INDEX tasks_revision ON tasks(user_id,revision);
CREATE INDEX tasks_parent ON tasks(user_id,parent_id) WHERE parent_id IS NOT NULL;
CREATE INDEX task_tags_tag ON task_tags(user_id,tag_id);

-- Cross-row guarantees a CHECK cannot express (Q108 one level, Q201 limits). Writes of one account are
-- serialized by the sync account lock, so the counts below cannot race inside the application.
CREATE FUNCTION ritmo_task_shape() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $body$
BEGIN
 IF NEW.parent_id IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM public.tasks p WHERE p.user_id=NEW.user_id AND p.id=NEW.parent_id AND p.parent_id IS NOT NULL) THEN
   RAISE EXCEPTION 'task_subtask_depth' USING ERRCODE='23514';
  END IF;
  IF EXISTS(SELECT 1 FROM public.tasks c WHERE c.user_id=NEW.user_id AND c.parent_id=NEW.id) THEN
   RAISE EXCEPTION 'task_subtask_depth' USING ERRCODE='23514';
  END IF;
  IF NEW.deleted_at IS NULL AND (SELECT count(*) FROM public.tasks s WHERE s.user_id=NEW.user_id AND s.parent_id=NEW.parent_id
     AND s.deleted_at IS NULL AND s.id<>NEW.id)>=50 THEN
   RAISE EXCEPTION 'task_subtask_limit' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $body$;
CREATE TRIGGER tasks_shape BEFORE INSERT OR UPDATE OF parent_id,deleted_at ON tasks FOR EACH ROW EXECUTE FUNCTION ritmo_task_shape();
CREATE FUNCTION ritmo_task_tag_limit() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $body$
BEGIN
 IF (SELECT count(*) FROM public.task_tags t WHERE t.user_id=NEW.user_id AND t.task_id=NEW.task_id)>=20 THEN
  RAISE EXCEPTION 'task_tag_limit' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $body$;
CREATE TRIGGER task_tags_limit BEFORE INSERT ON task_tags FOR EACH ROW EXECUTE FUNCTION ritmo_task_tag_limit();
REVOKE ALL ON FUNCTION ritmo_task_shape(),ritmo_task_tag_limit() FROM PUBLIC;

DO $policy$
DECLARE name text;
BEGIN
 FOREACH name IN ARRAY ARRAY['task_series','tasks','tags','task_tags']
 LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',name);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',name);
  EXECUTE format('CREATE POLICY account_isolation ON %I USING (user_id = nullif(current_setting(''app.user_id'', true), '''')::uuid) WITH CHECK (user_id = nullif(current_setting(''app.user_id'', true), '''')::uuid)',name);
 END LOOP;
END $policy$;
REVOKE ALL ON task_series,tasks,tags,task_tags FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE,DELETE ON task_series,tasks,tags,task_tags TO ritmo_domain;

-- XP and deletion feeds widened for tasks; module 'achievements' stays out until slice 4.
ALTER TABLE xp_events DROP CONSTRAINT xp_events_source_type_check, DROP CONSTRAINT xp_events_amount_check,
 DROP CONSTRAINT xp_events_module_check, DROP CONSTRAINT xp_events_budget_cost_check,
 ADD CONSTRAINT xp_events_source_type_check CHECK(source_type IN ('habit_log','task_completion')),
 ADD CONSTRAINT xp_events_module_check CHECK(module IN ('habits','tasks')),
 ADD CONSTRAINT xp_events_amount_check CHECK(
  (source_type='habit_log' AND module='habits' AND amount=10 AND budget_cost=10) OR
  (source_type='task_completion' AND module='tasks' AND amount IN (5,8,12) AND budget_cost IN (amount,2*amount)));
ALTER TABLE xp_award_decisions DROP CONSTRAINT xp_award_decisions_source_type_check,
 ADD CONSTRAINT xp_award_decisions_source_type_check CHECK(source_type IN ('habit_log','task_completion'));
ALTER TABLE xp_daily_budgets DROP CONSTRAINT xp_daily_budgets_module_check,
 ADD CONSTRAINT xp_daily_budgets_module_check CHECK(module IN ('habits','tasks'));
ALTER TABLE sync_deleted_ids DROP CONSTRAINT sync_deleted_ids_entity_kind_check,
 ADD CONSTRAINT sync_deleted_ids_entity_kind_check CHECK(entity_kind IN ('habit','task','tag'));

-- The xpBudget entity key gains its module ("xpBudget:<day>:<module>"). Receipts accepted before V7
-- keep replaying their projections. FORCE RLS also binds the table owner, so lift it only for this rewrite.
ALTER TABLE sync_operation_receipts NO FORCE ROW LEVEL SECURITY;
UPDATE sync_operation_receipts SET affected_keys=(
 SELECT jsonb_agg(CASE WHEN k ~ '^xpBudget:[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN to_jsonb(k||':habits') ELSE to_jsonb(k) END ORDER BY o)
 FROM jsonb_array_elements_text(affected_keys) WITH ORDINALITY t(k,o))
 WHERE jsonb_typeof(affected_keys)='array' AND jsonb_array_length(affected_keys)>0
  AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(affected_keys) e(k) WHERE e.k ~ '^xpBudget:[0-9]{4}-[0-9]{2}-[0-9]{2}$');
ALTER TABLE sync_operation_receipts FORCE ROW LEVEL SECURITY;
