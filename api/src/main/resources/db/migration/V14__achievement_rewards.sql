-- Q119–Q124: confirmed rewards are permanent XP grants with no daily budget.
ALTER TABLE xp_events DROP CONSTRAINT xp_events_source_type_check,
 DROP CONSTRAINT xp_events_module_check, DROP CONSTRAINT xp_events_amount_check,
 DROP CONSTRAINT xp_events_anchor_check,
 ADD CONSTRAINT xp_events_source_type_check CHECK(source_type IN ('habit_log','task_completion','achievement','streak_milestone')),
 ADD CONSTRAINT xp_events_module_check CHECK(module IN ('habits','tasks','achievements')),
 ADD CONSTRAINT xp_events_amount_check CHECK(
  (source_type='habit_log' AND module='habits' AND amount=10 AND budget_cost=10) OR
  (source_type='task_completion' AND module='tasks' AND amount IN (5,8,12) AND budget_cost IN (amount,2*amount)) OR
  (source_type='achievement' AND module='achievements' AND amount IN (30,50,100,200,300,500) AND budget_cost=0 AND active) OR
  (source_type='streak_milestone' AND module='achievements' AND amount IN (50,200,500,2000) AND budget_cost=0 AND active)),
 ADD CONSTRAINT xp_events_anchor_check CHECK((source_type='task_completion')=(anchor_at IS NOT NULL));

CREATE TABLE achievements (
 code text PRIMARY KEY, title text NOT NULL, description text NOT NULL, icon text NOT NULL,
 xp_reward integer NOT NULL CHECK(xp_reward>0), criteria jsonb NOT NULL
);
INSERT INTO achievements(code,title,description,icon,xp_reward,criteria) VALUES
 ('first_week','Primeira semana','Registre atividades em 7 dias diferentes.','calendar',50,'{"kind":"active_days","count":7}'),
 ('streak_7','Ofensiva global de 7 dias','Alcance 7 dias de registro na mesma ofensiva global.','flame',50,'{"kind":"global_streak","count":7}'),
 ('streak_30','Ofensiva global de 30 dias','Alcance 30 dias de registro na mesma ofensiva global.','flame',200,'{"kind":"global_streak","count":30}'),
 ('streak_100','Ofensiva global de 100 dias','Alcance 100 dias de registro na mesma ofensiva global.','flame',500,'{"kind":"global_streak","count":100}'),
 ('habits_100','100 hábitos registrados','Registre 100 cumprimentos de hábitos.','check',100,'{"kind":"habit_records","count":100}'),
 ('tasks_100','100 tarefas','Conclua 100 tarefas principais.','tasks',100,'{"kind":"tasks_completed","count":100}'),
 ('tasks_500','500 tarefas','Conclua 500 tarefas principais.','tasks',300,'{"kind":"tasks_completed","count":500}'),
 ('perfect_day','Dia perfeito','Cumpra todos os hábitos devidos em um dia com hábitos previstos.','star',30,'{"kind":"perfect_day"}'),
 ('active_days_30','30 dias usando o app','Registre atividades em 30 dias diferentes.','calendar',200,'{"kind":"active_days","count":30}');

CREATE TABLE user_achievements (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, id uuid NOT NULL,
 code text NOT NULL REFERENCES achievements(code), unlocked_at timestamptz NOT NULL, day_key date NOT NULL,
 xp_event_id uuid, revision bigint NOT NULL CHECK(revision>0),
 PRIMARY KEY(user_id,id), UNIQUE(user_id,code),
 FOREIGN KEY(user_id,xp_event_id,id) REFERENCES xp_events(user_id,id,source_id)
);
ALTER TABLE user_achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_achievements FORCE ROW LEVEL SECURITY;
CREATE POLICY account_isolation ON user_achievements
 USING (user_id=nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id=nullif(current_setting('app.user_id',true),'')::uuid);
REVOKE ALL ON achievements,user_achievements FROM PUBLIC;
GRANT SELECT ON achievements TO ritmo_domain;
GRANT SELECT,INSERT ON user_achievements TO ritmo_domain;
