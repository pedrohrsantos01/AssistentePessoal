-- REQ-GAM-018 / Q125. NULL is the default opt-out. All selected times have minute precision.
ALTER TABLE users ADD COLUMN streak_reminder_time time without time zone,
 ADD CONSTRAINT users_streak_reminder_time_minutes CHECK (
  streak_reminder_time < time '24:00:00' AND extract(second from streak_reminder_time)=0
 );
GRANT SELECT(streak_reminder_time), UPDATE(streak_reminder_time) ON users TO ritmo_domain;
