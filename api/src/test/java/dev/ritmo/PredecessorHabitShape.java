package dev.ritmo;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.SQLException;

/** Keeps old-schema upgrade fixtures writable by the current test API during setup. */
final class PredecessorHabitShape {
    private PredecessorHabitShape() {}

    static void allowCurrentProducer(Connection owner) throws SQLException,IOException {
        try(var statement=owner.createStatement();
            var quantities=PredecessorHabitShape.class.getResourceAsStream("/db/migration/V16__daily_quantitative_habits.sql");
            var weekdays=PredecessorHabitShape.class.getResourceAsStream("/db/migration/V18__fixed_habit_weekdays.sql");
            var intervals=PredecessorHabitShape.class.getResourceAsStream("/db/migration/V19__interval_habit_rules.sql");
            var weekly=PredecessorHabitShape.class.getResourceAsStream("/db/migration/V20__weekly_habit_rules.sql");
            var archive=PredecessorHabitShape.class.getResourceAsStream("/db/migration/V22__habit_archive.sql");
            var reactivation=PredecessorHabitShape.class.getResourceAsStream("/db/migration/V23__habit_reactivation_instant.sql");
            var negatives=PredecessorHabitShape.class.getResourceAsStream("/db/migration/V24__negative_habits.sql");
            var corrections=PredecessorHabitShape.class.getResourceAsStream("/db/migration/V25__correct_habit_type.sql")) {
            statement.execute("alter table habits add column reminder_times text[] not null default '{}'");
            statement.execute("alter table habit_binary_facts add column source text not null default 'manual'");
            if(quantities==null) throw new IOException("Missing V16 migration fixture");
            statement.execute(new String(quantities.readAllBytes(),StandardCharsets.UTF_8));
            if(weekdays==null) throw new IOException("Missing V18 migration fixture");
            statement.execute(new String(weekdays.readAllBytes(),StandardCharsets.UTF_8));
            if(intervals==null) throw new IOException("Missing V19 migration fixture");
            statement.execute(new String(intervals.readAllBytes(),StandardCharsets.UTF_8));
            if(weekly==null) throw new IOException("Missing V20 migration fixture");
            statement.execute(new String(weekly.readAllBytes(),StandardCharsets.UTF_8));
            if(archive==null) throw new IOException("Missing V22 migration fixture");
            statement.execute(new String(archive.readAllBytes(),StandardCharsets.UTF_8));
            if(reactivation==null) throw new IOException("Missing V23 migration fixture");
            statement.execute(new String(reactivation.readAllBytes(),StandardCharsets.UTF_8));
            if(negatives==null) throw new IOException("Missing V24 migration fixture");
            statement.execute(new String(negatives.readAllBytes(),StandardCharsets.UTF_8));
            if(corrections==null) throw new IOException("Missing V25 migration fixture");
            // The records of V21 are not part of this fixture, so only the columns of habits are added.
            statement.execute(new String(corrections.readAllBytes(),StandardCharsets.UTF_8).split("-- Q325")[0]);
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
            statement.execute("drop table habit_contributions,habit_rules");
            statement.execute("""
                alter table habits drop column reminder_times,drop column unit,drop column archived_at,drop column series_start_day_key,drop column reactivated_at,
                 drop column type_corrected_at,drop column type_revision,drop column type_start_day_key,
                 drop constraint habits_negative_daily_check,drop constraint habits_type_check,
                 add constraint habits_type_check check(type='binary'),
                 drop constraint habits_schedule_kind_check,add constraint habits_schedule_kind_check check(schedule_kind='daily')
                """);
            statement.execute("alter table habit_day_states drop column status");
            statement.execute("""
                alter table habit_binary_facts drop column source,drop constraint habit_binary_facts_kind_check,
                 add constraint habit_binary_facts_kind_check check(kind in ('mark','unmark'))
                """);
            statement.execute("create unique index habits_active_title on habits(user_id,title_key) where deleted_at is null");
        }
    }
}
