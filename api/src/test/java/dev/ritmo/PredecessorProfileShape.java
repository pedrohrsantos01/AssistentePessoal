package dev.ritmo;

import java.sql.DriverManager;
import java.sql.SQLException;
import org.testcontainers.postgresql.PostgreSQLContainer;

/** These fixtures use the current HTTP binary with a pre-streak Flyway target to write old sync history. */
final class PredecessorProfileShape {
    private PredecessorProfileShape() {}

    static void install(PostgreSQLContainer db) throws SQLException {
        execute(db,"""
            alter table users add column streaks_enabled boolean not null default true, add column streak_reminder_time time,
             add column briefing_layout jsonb, add column briefing_time time default time '07:00',
             add column ai_consent_at timestamptz, add column ai_consent_provider text,
             add column ai_consent_fallback text;
            grant select(streaks_enabled,streak_reminder_time,briefing_layout,briefing_time,ai_consent_at,ai_consent_provider,ai_consent_fallback),
             update(streaks_enabled,streak_reminder_time,briefing_layout,briefing_time,ai_consent_at,ai_consent_provider,ai_consent_fallback) on users to ritmo_domain;
            """);
    }

    static void remove(PostgreSQLContainer db) throws SQLException {
        execute(db,"alter table users drop column streaks_enabled, drop column streak_reminder_time, drop column briefing_layout, drop column briefing_time, drop column ai_consent_at, drop column ai_consent_provider, drop column ai_consent_fallback");
    }

    private static void execute(PostgreSQLContainer db,String sql) throws SQLException {
        try(var connection=DriverManager.getConnection(db.getJdbcUrl(),db.getUsername(),db.getPassword());
            var statement=connection.createStatement()) {
            statement.execute(sql);
        }
    }
}
