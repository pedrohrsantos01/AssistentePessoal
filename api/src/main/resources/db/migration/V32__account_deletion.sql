-- REQ-CTA-011 (Q169, Q349-Q353, G269-G273): account deletion with immediate effects and the daily physical purge.
-- The users row survives as a tombstone without personal data: e-mail and e-mail key become a hash, deleted_at marks the
-- deletion and purged_at the purge of every domain row. The revoked sessions and refresh tokens stay only until they
-- expire, so another device learns account_deleted; a later purge run removes them.
ALTER TABLE users ADD COLUMN purged_at timestamptz,
 ADD CONSTRAINT users_purged_after_deletion CHECK(purged_at IS NULL OR deleted_at IS NOT NULL);
CREATE INDEX users_pending_purge ON users(deleted_at,id) WHERE deleted_at IS NOT NULL AND purged_at IS NULL;
CREATE INDEX users_purged ON users(id) WHERE purged_at IS NOT NULL;

-- A deletion closes the account's web contexts with its own reason.
ALTER TABLE identity_web_contexts DROP CONSTRAINT identity_web_contexts_close_reason_check,
 ADD CONSTRAINT identity_web_contexts_close_reason_check CHECK(close_reason IN ('logout','recovery','reset','expiry','deletion'));

-- The purge runs with the domain login, under RLS and app.user_id, each module over its own tables. These tables had no
-- DELETE for the runtime; the rows of another account stay out of reach (FORCE RLS, policy on app.user_id).
GRANT DELETE ON streak_protections,user_achievements,habit_rules,habit_contributions,habit_streaks,calendar_accounts,calendars TO ritmo_domain;
