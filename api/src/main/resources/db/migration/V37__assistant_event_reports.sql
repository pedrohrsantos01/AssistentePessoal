-- spec/05, spec/00 §13.5 (issue .scratch/assistente/04, REQ-IA-004a): the assistant now creates events, so a report may name one.
ALTER TABLE assistant_actions DROP CONSTRAINT assistant_actions_entity_type_check,
 ADD CONSTRAINT assistant_actions_entity_type_check CHECK(entity_type IN ('task','habit','habitContribution','calendarEvent'));
