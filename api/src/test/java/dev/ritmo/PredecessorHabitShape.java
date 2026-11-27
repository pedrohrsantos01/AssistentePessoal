package dev.ritmo;

import java.sql.Connection;
import java.sql.SQLException;

/** Keeps old-schema upgrade fixtures writable by the current test API during setup. */
final class PredecessorHabitShape {
    private PredecessorHabitShape() {}

    static void allowCurrentProducer(Connection owner) throws SQLException {
        try(var statement=owner.createStatement()) {
            statement.execute("alter table habits add column reminder_times text[] not null default '{}'");
            statement.execute("alter table habit_binary_facts add column source text not null default 'manual'");
        }
    }

    static void restore(Connection owner,String user) throws SQLException {
        // Restore the predecessor's wire and physical shapes before running any upgrade.
        try(var update=owner.prepareStatement("""
            update sync_changes set envelope=jsonb_set(envelope,'{entities}',(
                select jsonb_agg(case when e.value->>'kind'='habit' then e.value #- '{value,reminderTimes}' else e.value end order by e.ordinality)
                from jsonb_array_elements(envelope->'entities') with ordinality e(value,ordinality)
            )) where user_id=?::uuid
            """)) {
            update.setString(1,user);update.executeUpdate();
        }
        try(var statement=owner.createStatement()) {
            statement.execute("alter table habits drop column reminder_times");
            statement.execute("alter table habit_binary_facts drop column source");
        }
    }
}
