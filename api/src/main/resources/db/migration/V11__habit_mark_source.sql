-- REQ-HAB-008 / Q259: preserve the origin of the private binary fact.
ALTER TABLE habit_binary_facts ADD COLUMN source text NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'notification'));
