package dev.ritmo.habits;

import dev.ritmo.shared.BusinessFailure;
import dev.ritmo.shared.Entity;
import dev.ritmo.shared.Json;
import dev.ritmo.shared.Sql;
import java.util.List;
import tools.jackson.databind.JsonNode;

/** Quantitative contributions are immutable except for a one-way reversal. */
final class Quantities {
    private static final String DUE_AT = """
        coalesce((select case r.schedule_kind
          when 'weekdays' then extract(isodow from destination.day_key)::int=any(r.weekdays)
          when 'interval' then mod(destination.day_key-r.effective_day_key,r.interval_days)=0
          else true end
        from habit_rules r where r.user_id=h.user_id and r.habit_id=h.id and r.effective_day_key<=destination.day_key
        order by r.effective_day_key desc,r.revision desc limit 1),true)
        """;
    private final Sql db;

    Quantities(Sql db) {this.db=db;}

    void insertRule(String user,String habit,String day,String amount,JsonNode schedule,String occurred,String now,String revision) {
        String kind=schedule.path("scheduleKind").asString("daily");
        db.execute("""
            insert into habit_rules(user_id,id,habit_id,schedule_kind,weekdays,interval_days,times_per_week,effective_day_key,target_amount,proposed_at,accepted_at,revision)
            values(?::uuid,?::uuid,?::uuid,?,
             case when ?::jsonb is null then null else array(select value::int from jsonb_array_elements_text(?::jsonb)) end,
             ?::int,?::int,?::date,?::numeric,?::timestamptz,?::timestamptz,?::bigint)
            """,user,Json.id(),habit,kind,schedule.has("weekdays")?schedule.path("weekdays").toString():null,
            schedule.has("weekdays")?schedule.path("weekdays").toString():null,
            schedule.path("intervalDays").asString(null),schedule.path("timesPerWeek").asString(null),day,amount,occurred,now,revision);
    }

    boolean isDue(String user,String habit,String day) {
        return db.one("""
            select to_jsonb(%s) from habits h cross join (values (?::date)) destination(day_key)
            where h.user_id=?::uuid and h.id=?::uuid
            """.formatted(DUE_AT),day,user,habit).asBoolean();
    }

    /** N of the {@code times_per_week} rule in force on the day, or 0 under any other rule. */
    int weeklyQuota(String user,String habit,String day) {
        return db.one("""
            select to_jsonb(coalesce((select case when r.schedule_kind='times_per_week' then r.times_per_week else 0 end
            from habit_rules r where r.user_id=?::uuid and r.habit_id=?::uuid and r.effective_day_key<=?::date
            order by r.effective_day_key desc,r.revision desc limit 1),0))
            """,user,habit,day).asInt();
    }

    /** Other recorded days of the habit in the logical week (Monday to Sunday) that contains the day. */
    java.util.List<String> weekSources(String user,String habit,String day,String except) {
        return db.rows("""
            select to_jsonb(id) from habit_day_states where user_id=?::uuid and habit_id=?::uuid and id<>?::uuid
            and day_key between date_trunc('week',?::date)::date and date_trunc('week',?::date)::date+6
            """,user,habit,except,day,day).stream().map(v->v.asString()).toList();
    }

    /** The latest accepted rule, which a new proposal replaces or follows. */
    boolean weeklyRuleInvolved(String user,String habit) {
        return db.one("""
            select to_jsonb(coalesce((select schedule_kind='times_per_week' from habit_rules where user_id=?::uuid and habit_id=?::uuid
            order by effective_day_key desc,revision desc limit 1),false))
            """,user,habit).asBoolean();
    }

    int dueCount(String user,String day) {
        return db.one("""
            select to_jsonb(count(*)) from habits h cross join (values (?::date)) destination(day_key)
            where h.user_id=?::uuid and h.deleted_at is null and h.archived_at is null and h.start_day_key<=destination.day_key
            and %s
            """.formatted(DUE_AT),day,user).asInt();
    }

    boolean record(String user,String habit,String day,JsonNode command,String occurred,String now,String revision) {
        String id=command.path("contributionId").asString();
        if(command.path("type").asString().equals("habit.addContribution")) {
            String amount=command.path("amount").asString();
            var existing=db.rows("""
                select to_jsonb(habit_id=?::uuid and day_key=?::date and amount=?::numeric and occurred_at=?::timestamptz)
                from habit_contributions where user_id=?::uuid and id=?::uuid
                """,habit,day,amount,occurred,user,id);
            if(existing.isEmpty()) {
                db.execute("""
                    insert into habit_contributions(user_id,id,habit_id,day_key,amount,occurred_at,revision)
                    values(?::uuid,?::uuid,?::uuid,?::date,?::numeric,?::timestamptz,?::bigint)
                    """,user,id,habit,day,amount,occurred,revision);
            } else if(!existing.getFirst().asBoolean()) throw new BusinessFailure("id_content_conflict");
        } else {
            db.one("""
                select to_jsonb(id) from habit_contributions where user_id=?::uuid and id=?::uuid and habit_id=?::uuid and day_key=?::date
                """,user,id,habit,day);
            db.execute("""
                update habit_contributions set reverted_at=?::timestamptz,revision=?::bigint
                where user_id=?::uuid and id=?::uuid and habit_id=?::uuid and day_key=?::date and reverted_at is null
                """,now,revision,user,id,habit,day);
        }
        return fulfilled(user,habit,day);
    }

    boolean fulfilled(String user,String habit,String day) {
        return db.one("""
            select to_jsonb(coalesce((
                select sum(amount) from habit_contributions where user_id=?::uuid and habit_id=?::uuid and day_key=?::date and reverted_at is null
            ),0)>=(
                select target_amount from habit_rules where user_id=?::uuid and habit_id=?::uuid and effective_day_key<=?::date
                order by effective_day_key desc,revision desc limit 1
            ))
            """,user,habit,day,user,habit,day).asBoolean();
    }

    List<JsonNode> recordedSince(String user,String habit,String effective) {
        return db.rows("""
            select jsonb_build_object('id',id,'dayKey',day_key,'done',done)
            from habit_day_states where user_id=?::uuid and habit_id=?::uuid and day_key>=?::date
            order by day_key
            """,user,habit,effective);
    }

    void appendProjections(String user,String revision,List<Entity> into) {
        db.rows("""
            select jsonb_build_object('habitRuleId',r.id,'habitId',r.habit_id,'scheduleKind',r.schedule_kind,'targetAmount',r.target_amount::text,
            'effectiveDayKey',r.effective_day_key,'revision',r.revision::text,
            'proposedAt',to_char(r.proposed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
            'acceptedAt',to_char(r.accepted_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
            || case when r.weekdays is null then '{}'::jsonb else jsonb_build_object('weekdays',r.weekdays) end
            || case when r.interval_days is null then '{}'::jsonb else jsonb_build_object('intervalDays',r.interval_days) end
            || case when r.times_per_week is null then '{}'::jsonb else jsonb_build_object('timesPerWeek',r.times_per_week) end
            from habit_rules r join habits h on h.user_id=r.user_id and h.id=r.habit_id
            where r.user_id=?::uuid and h.deleted_at is null and (?::bigint is null or r.revision=?::bigint)
            """,user,revision,revision).forEach(value->into.add(new Entity("habitRule",value)));
        db.rows("""
            select jsonb_build_object('contributionId',c.id,'habitId',c.habit_id,'dayKey',c.day_key,'amount',c.amount::text,
            'occurredAt',to_char(c.occurred_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
            'revertedAt',to_char(c.reverted_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'revision',c.revision::text)
            from habit_contributions c join habits h on h.user_id=c.user_id and h.id=c.habit_id
            where c.user_id=?::uuid and h.deleted_at is null and (?::bigint is null or c.revision=?::bigint)
            """,user,revision,revision).forEach(value->into.add(new Entity("habitContribution",value)));
    }
}
