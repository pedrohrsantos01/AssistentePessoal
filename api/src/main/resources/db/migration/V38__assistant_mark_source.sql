-- Spec/00 §3 and §13.2 (Q259), PRD §4: a mark made through the assistant says whether the request was typed or spoken.
ALTER TABLE habit_binary_facts DROP CONSTRAINT habit_binary_facts_source_check,
    ADD CONSTRAINT habit_binary_facts_source_check CHECK (source IN ('manual', 'notification', 'assistant_text', 'assistant_voice'));
