-- REQ-HAB-008 / Q248: a whole list of up to three local times for binary daily habits.
ALTER TABLE habits ADD COLUMN reminder_times text[] NOT NULL DEFAULT '{}';
ALTER TABLE habits ADD CONSTRAINT habits_reminder_times_valid CHECK (
    cardinality(reminder_times) <= 3
    AND reminder_times::text ~ '^[{](([01][0-9]|2[0-3]):[0-5][0-9](,([01][0-9]|2[0-3]):[0-5][0-9])*)?[}]$'
);
