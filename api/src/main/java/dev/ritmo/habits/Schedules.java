package dev.ritmo.habits;

import dev.ritmo.shared.Sql;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * The server's single definition of the schedule rule in force on a habit's day and of its due days (Q132/Q281/Q288),
 * the counterpart of {@code schedule.ts}. Only schedule rules count: a target rule is always daily, so a habit without a
 * schedule rule in force on the day is daily. Rules from before a type correction no longer exist for it (Q323).
 */
final class Schedules {
    private record Rule(LocalDate effective,String kind,Set<Integer> weekdays,int intervalDays,int timesPerWeek) {}
    /** Rules of each habit, newest first by effective day and revision. */
    private final Map<String,List<Rule>> byHabit;

    private Schedules(Map<String,List<Rule>> byHabit) {this.byHabit=byHabit;}

    /** Rules of every active habit of the user. */
    static Schedules of(Sql db,String user) {return load(db,user,null);}

    /** Rules of one active habit, read again after each accepted rule. */
    static Schedules of(Sql db,String user,String habit) {return load(db,user,habit);}

    private static Schedules load(Sql db,String user,String habit) {
        var byHabit=new HashMap<String,List<Rule>>();
        for(var rule:db.rows("""
            select jsonb_build_object('habitId',r.habit_id,'effective',r.effective_day_key,'kind',r.schedule_kind,'weekdays',r.weekdays,
            'intervalDays',r.interval_days,'timesPerWeek',r.times_per_week)
            from habit_rules r join habits h on h.user_id=r.user_id and h.id=r.habit_id
            where r.user_id=?::uuid and h.deleted_at is null and r.target_amount is null
            and (h.type_revision is null or r.revision>=h.type_revision) and (?::uuid is null or r.habit_id=?::uuid)
            order by r.effective_day_key desc,r.revision desc
            """,user,habit,habit)) {
            var weekdays=new HashSet<Integer>();
            rule.path("weekdays").forEach(day->weekdays.add(day.asInt()));
            byHabit.computeIfAbsent(rule.path("habitId").asString(),id->new ArrayList<>())
                .add(new Rule(LocalDate.parse(rule.path("effective").asString()),rule.path("kind").asString(),weekdays,
                    rule.path("intervalDays").asInt(),rule.path("timesPerWeek").asInt()));
        }
        return new Schedules(byHabit);
    }

    private Optional<Rule> inForce(String habit,LocalDate day) {
        return byHabit.getOrDefault(habit,List.of()).stream().filter(rule->!rule.effective().isAfter(day)).findFirst();
    }

    /** Due on the habit's day. A weekly quota leaves every day open until the week's quota (Q132). */
    boolean dueOnHabitDay(String habit,LocalDate day) {
        return inForce(habit,day).map(rule->switch(rule.kind()) {
            case "weekdays"->rule.weekdays().contains(day.getDayOfWeek().getValue());
            case "interval"->ChronoUnit.DAYS.between(rule.effective(),day)%rule.intervalDays()==0;
            default->true;
        }).orElse(true);
    }

    /** Day of a daily series: due under its rule and not governed by a weekly quota, evaluated per week (Q281/Q288). */
    boolean dueInDailySeries(String habit,LocalDate day) {
        return dueOnHabitDay(habit,day)&&weeklyQuota(habit,day)==0;
    }

    /** N of the {@code times_per_week} rule in force on the day, or 0 under any other rule. */
    int weeklyQuota(String habit,LocalDate day) {
        return inForce(habit,day).map(Rule::timesPerWeek).orElse(0);
    }

    /** Q29: the latest accepted rule, which a new proposal replaces or follows, is a weekly quota. */
    boolean weeklyRuleInvolved(String habit) {
        return weeklyQuota(habit,LocalDate.MAX)>0;
    }
}
