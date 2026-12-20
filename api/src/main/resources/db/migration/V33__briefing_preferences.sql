-- REQ-BRF-004 / Q146 / Q361: ordered {card, hidden} list per account; NULL = automatic order.
-- REQ-BRF-006 / Q148: morning briefing time, minute precision; NULL = turned off. Default 07:00, existing accounts included.
ALTER TABLE users ADD COLUMN briefing_layout jsonb,
 ADD COLUMN briefing_time time without time zone DEFAULT time '07:00',
 ADD CONSTRAINT users_briefing_layout_list CHECK (briefing_layout IS NULL OR jsonb_typeof(briefing_layout)='array'),
 ADD CONSTRAINT users_briefing_time_minutes CHECK (
  briefing_time < time '24:00:00' AND extract(second from briefing_time)=0
 );
GRANT SELECT(briefing_layout,briefing_time), UPDATE(briefing_layout,briefing_time) ON users TO ritmo_domain;
