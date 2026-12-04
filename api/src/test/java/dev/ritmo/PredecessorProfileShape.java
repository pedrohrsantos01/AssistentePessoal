package dev.ritmo;

import java.sql.DriverManager;
import java.sql.SQLException;
import org.testcontainers.postgresql.PostgreSQLContainer;

/** These fixtures use the current HTTP binary with a pre-streak Flyway target to write old sync history. */
final class PredecessorProfileShape {
    private PredecessorProfileShape() {}

    static void install(PostgreSQLContainer db) throws SQLException {
        execute(db,"""
            alter table users add column streaks_enabled boolean not null default true, add column streak_reminder_time time;
            grant select(streaks_enabled,streak_reminder_time), update(streaks_enabled,streak_reminder_time) on users to ritmo_domain;
            """);
    }

    static void remove(PostgreSQLContainer db) throws SQLException {
        execute(db,"alter table users drop column streaks_enabled, drop column streak_reminder_time");
    }

    private static void execute(PostgreSQLContainer db,String sql) throws SQLException {
        try(var connection=DriverManager.getConnection(db.getJdbcUrl(),db.getUsername(),db.getPassword());
            var statement=connection.createStatement()) {
            statement.execute(sql);
        }
    }
}
