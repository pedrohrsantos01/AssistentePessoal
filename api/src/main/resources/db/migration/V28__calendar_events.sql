-- REQ-AGD-003/009/017/017a (Q143, Q144, Q192): the event cache of the selected calendars, kept by the server.
-- Google's sync token belongs to each calendar's event list, so it lives on calendars (calendar_accounts.sync_token stays
-- unused). Only selected calendars are synchronized.
ALTER TABLE calendars ADD COLUMN sync_token text CHECK(sync_token IS NULL OR length(sync_token) BETWEEN 1 AND 2048);

-- All-day events keep civil dates as UTC midnights, the end exclusive. A timed event without an end has ends_at null
-- (estimated as one hour by the app, spec/12 §8.12). revision is null while the event never entered the feed, because it
-- lies beyond the +90-day window or ended before the -30-day one; once in the feed, every change of it is published.
-- A removed event keeps only what prevents its resurrection: the content goes.
CREATE TABLE calendar_events (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 id uuid NOT NULL,
 calendar_id uuid NOT NULL,
 external_id text NOT NULL CHECK(length(external_id) BETWEEN 1 AND 1024),
 title text CHECK(char_length(title) BETWEEN 1 AND 500),
 description text CHECK(char_length(description) BETWEEN 1 AND 8000),
 location text CHECK(char_length(location) BETWEEN 1 AND 1000),
 starts_at timestamptz NOT NULL,
 ends_at timestamptz CHECK(ends_at>starts_at),
 is_all_day boolean NOT NULL,
 timezone text CHECK(length(timezone) BETWEEN 1 AND 64),
 status text NOT NULL CHECK(status IN ('confirmed','tentative','cancelled')),
 cancelled_at timestamptz,
 recurring_event_id text CHECK(length(recurring_event_id) BETWEEN 1 AND 1024),
 origin text NOT NULL DEFAULT 'google' CHECK(origin IN ('google','local')),
 sync_status text CHECK(sync_status IN ('pending','failed')),
 revision bigint CHECK(revision>0),
 deleted_at timestamptz,
 PRIMARY KEY(user_id,id),
 FOREIGN KEY(user_id,calendar_id) REFERENCES calendars(user_id,id),
 CHECK((status='cancelled')=(cancelled_at IS NOT NULL)),
 CHECK((origin='google')=(sync_status IS NULL)),
 CHECK(NOT is_all_day OR (ends_at IS NOT NULL AND timezone IS NULL)),
 CHECK(deleted_at IS NULL OR (title IS NULL AND description IS NULL AND location IS NULL))
);
CREATE UNIQUE INDEX calendar_events_external ON calendar_events(user_id,calendar_id,external_id) WHERE deleted_at IS NULL;
CREATE INDEX calendar_events_window ON calendar_events(user_id,starts_at) WHERE deleted_at IS NULL;
ALTER TABLE calendar_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_events FORCE ROW LEVEL SECURITY;
CREATE POLICY account_isolation ON calendar_events
 USING (user_id=nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id=nullif(current_setting('app.user_id',true),'')::uuid);
REVOKE ALL ON calendar_events FROM PUBLIC;
-- DELETE: events that ended long before the window, and removals past the feed retention, leave the cache.
GRANT SELECT,INSERT,UPDATE,DELETE ON calendar_events TO ritmo_domain;
