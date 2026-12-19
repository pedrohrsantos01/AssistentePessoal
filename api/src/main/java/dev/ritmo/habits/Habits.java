package dev.ritmo.habits;
import dev.ritmo.shared.*;
import jakarta.validation.Validator;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.text.Normalizer;
import java.time.*;
import java.util.List;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.function.BiPredicate;
import org.springframework.stereotype.Service;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.ApplicationEventPublisher;
import tools.jackson.databind.JsonNode;

@Service
public class Habits {
    /** Q317: a reactivation keeps {@code archived_at}, so a habit is archived while that instant is the later of the two. */
    private static final String ARCHIVED="(archived_at is not null and (reactivated_at is null or archived_at>reactivated_at))";
    private final Sql db; private final ApplicationEventPublisher events; private final Clock clock;
    private final Validator validator; private final Quantities quantities;
    public Habits(@Qualifier("domainSql") Sql db,ApplicationEventPublisher events,Clock clock,Validator validator) {
        this.db=db;this.events=events;this.clock=clock;this.validator=validator;this.quantities=new Quantities(db);
    }
    private record ReminderTimes(@Size(max=3) List<@Pattern(regexp="([01][0-9]|2[0-3]):[0-5][0-9]") String> values) {}
    public record RecordedDay(String habitId,LocalDate day,boolean completed) {}
    /** Days with an explicit record. A negative one, relapse included (Q319), never fulfils a day here: see {@link #negativeSeries}. */
    public List<RecordedDay> streakDays(String user) {
        return db.rows("""
            select jsonb_build_object('habitId',h.id,'dayKey',d.day_key,'completed',d.done and h.type<>'negative') from habit_day_states d
            join habits h on h.user_id=d.user_id and h.id=d.habit_id
            where d.user_id=?::uuid and h.deleted_at is null and d.day_key>=h.start_day_key
              and (d.done or d.status is not null or (h.type='quantitative' and exists(
                select 1 from habit_contributions c where c.user_id=d.user_id and c.habit_id=d.habit_id
                and c.day_key=d.day_key and c.reverted_at is null)))
            """,user).stream().map(row->new RecordedDay(row.path("habitId").asString(),
                LocalDate.parse(row.path("dayKey").asString()),row.path("completed").asBoolean())).toList();
    }
    /**
     * REQ-HAB-012: the current series of a negative habit, from its start or last reactivation, until {@code frozenFrom} while
     * archived. It advances on every closed day without a relapse (Q314); today only counts with an explicit {@code resisted}
     * (Q311). {@code relapses} and {@code resisted} hold every recorded day, older series included.
     */
    public record NegativeSeries(String habitId,LocalDate start,LocalDate frozenFrom,java.util.Set<LocalDate> relapses,java.util.Set<LocalDate> resisted) {}
    public List<NegativeSeries> negativeSeries(String user,JsonNode profileTimeContext) {
        return db.rows("""
            select jsonb_build_object('id',h.id,'start',coalesce(h.series_start_day_key,h.start_day_key),
            'archivedAt',case when %s then to_char(h.archived_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') end,
            'days',coalesce((select jsonb_object_agg(d.day_key,d.status) from habit_day_states d
              where d.user_id=h.user_id and d.habit_id=h.id and d.status is not null),'{}'::jsonb))
            from habits h where h.user_id=?::uuid and h.deleted_at is null and h.type='negative' order by h.id
            """.formatted(ARCHIVED),user).stream().map(row->{
                var relapses=new java.util.HashSet<LocalDate>();var resisted=new java.util.HashSet<LocalDate>();
                row.path("days").properties().forEach(day->(day.getValue().asString().equals("relapse")?relapses:resisted).add(LocalDate.parse(day.getKey())));
                return new NegativeSeries(row.path("id").asString(),LocalDate.parse(row.path("start").asString()),
                    row.path("archivedAt").isNull()?null:logicalDay(Instant.parse(row.path("archivedAt").asString()),profileTimeContext),relapses,resisted);
            }).toList();
    }
    public java.util.Map<String,LocalDate> habitStarts(String user) {
        var starts=new java.util.HashMap<String,LocalDate>();
        db.rows("""
            select jsonb_build_object('id',id,'day',start_day_key) from habits
            where user_id=?::uuid and deleted_at is null
            """,user).forEach(row->starts.put(row.path("id").asString(),LocalDate.parse(row.path("day").asString())));
        return starts;
    }

    /**
     * Q134/Q301: the days of each habit's daily series ({@link Schedules#dueInDailySeries}), without the logical days from its
     * archiving (its series freezes) or, for a reactivated one, those of the gap before its new series.
     */
    public BiPredicate<String,LocalDate> dueInDailySeries(String user,JsonNode profileTimeContext) {
        var schedules=Schedules.of(db,user);var series=inSeries(user,profileTimeContext);
        return (habit,day)->series.test(habit,day)&&schedules.dueInDailySeries(habit,day);
    }
    /** The gap before the new series that starts on {@code restart}; {@code from} is null when the archiving it undid is unknown. */
    private record Pause(boolean negative,LocalDate from,LocalDate restart,java.util.TreeSet<LocalDate> recorded) {
        /**
         * An own record inside the gap was made offline after reactivating (Q318) and still belongs to the old series. Before the
         * gap, the old series goes up to its last fulfilment, or up to the archiving for a negative habit, which advances without
         * records. Without that archiving, unknown before V23 and once archived again (Q309), only the records tell where it ended.
         */
        boolean inSeries(LocalDate day) {
            if(!day.isBefore(restart)||recorded.contains(day)) return true;
            if(from!=null&&!day.isBefore(from)) return false;
            if(negative) return true;
            var last=recorded.lower(from==null||from.isAfter(restart)?restart:from);
            return last!=null&&!day.isAfter(last);
        }
    }
    /** Q134/Q301: false on the days an archiving or the gap before a new series leaves without any due day. */
    private BiPredicate<String,LocalDate> inSeries(String user,JsonNode profileTimeContext) {
        var archivedFrom=new HashMap<String,LocalDate>();var pauses=new HashMap<String,Pause>();var typeStarts=new HashMap<String,LocalDate>();
        for(var row:db.rows("""
            select jsonb_build_object('id',h.id,'negative',h.type='negative','archived',%1$s,
            'archivedAt',to_char(h.archived_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
            'series',h.series_start_day_key,'typeStart',h.type_start_day_key,'recorded',coalesce((select jsonb_agg(d.day_key) from habit_day_states d where d.user_id=h.user_id
              and d.habit_id=h.id and (d.done or d.status is not null) and d.day_key<h.series_start_day_key),'[]'::jsonb))
            from habits h where h.user_id=?::uuid and h.deleted_at is null and (%1$s or h.series_start_day_key is not null)
            """.formatted(ARCHIVED),user)) {
            String id=row.path("id").asString();boolean archived=row.path("archived").asBoolean();
            var from=row.path("archivedAt").isNull()?null:logicalDay(Instant.parse(row.path("archivedAt").asString()),profileTimeContext);
            if(archived) archivedFrom.put(id,from);
            if(row.path("series").isNull()) continue;
            var recorded=new java.util.TreeSet<LocalDate>();
            row.path("recorded").forEach(day->recorded.add(LocalDate.parse(day.asString())));
            if(!row.path("typeStart").isNull()) typeStarts.put(id,LocalDate.parse(row.path("typeStart").asString()));
            pauses.put(id,new Pause(row.path("negative").asBoolean(),archived?null:from,LocalDate.parse(row.path("series").asString()),recorded));
        }
        return (habit,day)->{
            var from=archivedFrom.get(habit);
            if(from!=null&&!day.isBefore(from)) return false;
            var pause=pauses.get(habit);
            if(pause==null) return true;
            // Q323: before the acceptance of a type correction only the days recorded offline after it count.
            var typeStart=typeStarts.get(habit);
            if(typeStart!=null&&day.isBefore(typeStart)) return pause.recorded().contains(day);
            return pause.inSeries(day);
        };
    }
    /** N of the weekly rule in force on the day, or 0 when the day follows a daily series. */
    public java.util.function.ToIntBiFunction<String,LocalDate> weeklyQuota(String user) {
        return Schedules.of(db,user)::weeklyQuota;
    }

    public void execute(String user,JsonNode operation,String revision,JsonNode profileTimeContext) {
        var command=operation.path("command");
        String type=command.path("type").asString(),habit=command.path("habitId").asString();
        Instant acceptedAt=clock.instant();
        String now=acceptedAt.toString(),occurred=operation.path("occurredAt").asString();
        if(Instant.parse(occurred).isAfter(acceptedAt.plusSeconds(86400))) throw new BusinessFailure("day_invalid");
        boolean contribution=type.equals("habit.addContribution")||type.equals("habit.revertContribution");
        boolean negative=type.equals("habit.recordNegative");
        if(type.equals("habit.create")||type.equals("habit.mark")||type.equals("habit.unmark")||contribution||negative) {
            String target=command.path(type.equals("habit.create")?"startDayKey":"dayKey").asString();
            if(LocalDate.parse(target).isAfter(logicalDay(acceptedAt,profileTimeContext).plusDays(1))) throw new BusinessFailure("day_invalid");
        }
        if(type.equals("habit.create")) {
            if(!db.rows("select to_jsonb(entity_id) from sync_deleted_ids where user_id=?::uuid and entity_kind='habit' and entity_id=?::uuid",user,habit).isEmpty()) throw new BusinessFailure("id_content_conflict");
            String title=title(command.path("title").asString());
            ensureTitle(user,title,habit);
            if(!db.rows("select to_jsonb(id) from habits where user_id=?::uuid and id=?::uuid",user,habit).isEmpty()) throw new BusinessFailure("id_content_conflict");
            String day=command.path("startDayKey").asString();
            if(!day.equals(logicalDay(Instant.parse(occurred),command.path("timeContext")).toString())) throw new BusinessFailure("day_invalid");
            String habitType=command.path("habitType").asString();
            String scheduleKind=command.path("scheduleKind").asString();
            String unit=unit(command);
            db.execute("""
                insert into habits(user_id,id,title,title_key,type,unit,schedule_kind,start_day_key,creation_time_context,icon,color,sort_order,created_at,updated_at,revision,reminder_times)
                values(?::uuid,?::uuid,?,?,?,?,?,?::date,?::jsonb,?,?,?::int,?::timestamptz,?::timestamptz,?::bigint,array(select jsonb_array_elements_text(?::jsonb)))
                """,user,habit,title,key(title),habitType,unit,scheduleKind,day,command.path("timeContext").toString(),nullable(command,"iconKey"),nullable(command,"colorToken"),
                command.path("sortOrder").asString(),now,now,revision,reminderTimes(command));
            if(habitType.equals("quantitative")||!scheduleKind.equals("daily"))
                quantities.insertRule(user,habit,day,command.path("targetAmount").asString(null),command,occurred,now,revision);
            return;
        }
        JsonNode existing=db.one("""
            select jsonb_build_object('start',start_day_key,'type',type,'archived',%s,
            'archivedAt',to_char(archived_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
            'reactivatedAt',to_char(reactivated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
            'typeCorrectedAt',to_char(type_corrected_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
            'series',series_start_day_key) from habits where user_id=?::uuid and id=?::uuid and deleted_at is null
            """.formatted(ARCHIVED),user,habit);
        if(type.equals("habit.delete")) {
            var sources=db.rows("select to_jsonb(id) from habit_day_states where user_id=?::uuid and habit_id=?::uuid",user,habit).stream().map(v->v.asString()).toList();
            db.execute("update habits set deleted_at=?::timestamptz,updated_at=?::timestamptz,revision=?::bigint where user_id=?::uuid and id=?::uuid",now,now,revision,user,habit);
            db.execute("insert into sync_deleted_ids(user_id,entity_kind,entity_id,deleted_revision) values(?::uuid,'habit',?::uuid,?::bigint)",user,habit,revision);
            db.execute("update habit_day_states set done=false,status=null,revision=?::bigint where user_id=?::uuid and habit_id=?::uuid",revision,user,habit);
            events.publishEvent(new HabitDeleted(user,sources,existing.path("start").asString(),revision,operation.path("operationId").asString(),now));
            return;
        }
        if(type.equals("habit.patchMetadata")) {
            var patch=command.path("patch");
            if(patch.has("title")) {
                String title=title(patch.path("title").asString());ensureTitle(user,title,habit);
                db.execute("update habits set title=?,title_key=? where user_id=?::uuid and id=?::uuid",title,key(title),user,habit);
            }
            if(patch.has("iconKey")) db.execute("update habits set icon=? where user_id=?::uuid and id=?::uuid",nullable(patch,"iconKey"),user,habit);
            if(patch.has("colorToken")) db.execute("update habits set color=? where user_id=?::uuid and id=?::uuid",nullable(patch,"colorToken"),user,habit);
            if(patch.has("sortOrder")) db.execute("update habits set sort_order=?::int where user_id=?::uuid and id=?::uuid",patch.path("sortOrder").asString(),user,habit);
            if(patch.has("reminderTimes")) db.execute("""
                update habits set reminder_times=array(select jsonb_array_elements_text(?::jsonb)) where user_id=?::uuid and id=?::uuid
                """,reminderTimes(patch),user,habit);
            if(patch.has("archivedAt")) archive(user,habit,patch.path("archivedAt"),occurred,acceptedAt,profileTimeContext,revision);
            db.execute("update habits set revision=?::bigint,updated_at=?::timestamptz where user_id=?::uuid and id=?::uuid",revision,now,user,habit);
            return;
        }
        if(type.equals("habit.correctType")) {
            correctType(user,habit,existing,command,occurred,acceptedAt,profileTimeContext,revision);
            return;
        }
        // Q326: what another device did under the previous type arrives after the accepted correction and is refused by name.
        boolean corrected=!existing.path("typeCorrectedAt").isNull();
        var otherType=corrected?"habit_type_changed":"resource_inaccessible";
        if(type.equals("habit.proposeRule")) {
            boolean targetChange=command.has("targetAmount");
            if(!existing.path("type").asString().equals(targetChange?"quantitative":"binary")) throw new BusinessFailure(otherType);
            LocalDate today=logicalDay(acceptedAt,profileTimeContext),start=LocalDate.parse(existing.path("start").asString());
            // Q29: entering, leaving or changing a weekly quota waits for the next logical Monday after acceptance.
            boolean weekly=!targetChange&&(command.path("schedule").path("scheduleKind").asString().equals("times_per_week")
                ||Schedules.of(db,user,habit).weeklyRuleInvolved(habit));
            LocalDate next=weekly?today.with(java.time.temporal.TemporalAdjusters.next(DayOfWeek.MONDAY)):today.plusDays(1);
            String effective=(next.isBefore(start)?start:next).toString();
            var recorded=quantities.recordedSince(user,habit,effective);
            var prior=Schedules.of(db,user,habit);
            quantities.insertRule(user,habit,effective,command.path("targetAmount").asString(null),command.path("schedule"),occurred,now,revision);
            var current=Schedules.of(db,user,habit);
            String op=operation.path("operationId").asString();
            // Accepted contributions can be one day ahead of the profile's current day.
            for(var saved:recorded) {
                String day=saved.path("dayKey").asString();
                boolean previous=saved.path("done").asBoolean();
                boolean done=targetChange?quantities.fulfilled(user,habit,day):previous;
                boolean due=targetChange||current.dueOnHabitDay(habit,LocalDate.parse(day));
                if(done!=previous||done&&!targetChange&&due!=prior.dueOnHabitDay(habit,LocalDate.parse(day)))
                    publishDay(user,saved.path("id").asString(),day,done,due,revision,op,now);
            }
            if(!targetChange) events.publishEvent(new HabitScheduleChanged(user,effective,revision));
            return;
        }
        if(!existing.path("type").asString().equals(contribution?"quantitative":negative?"negative":"binary")) throw new BusinessFailure(otherType);
        // The type alone does not tell an amount in the previous unit, so it is told by its instant.
        if(contribution&&corrected&&Instant.parse(occurred).isBefore(Instant.parse(existing.path("typeCorrectedAt").asString()))) throw new BusinessFailure(otherType);
        String day=command.path("dayKey").asString(),op=operation.path("operationId").asString();
        LocalDate logical=logicalDay(Instant.parse(occurred),command.path("timeContext")),requested=LocalDate.parse(day);
        if(requested.isBefore(logical.minusDays(7))||requested.isAfter(logical)||requested.isBefore(LocalDate.parse(existing.path("start").asString()))) throw new BusinessFailure("day_invalid");
        if(!recordableInSeries(existing,Instant.parse(occurred),requested,command.path("timeContext"))) throw new BusinessFailure("day_invalid");
        var found=db.rows("select to_jsonb(id) from habit_day_states where user_id=?::uuid and habit_id=?::uuid and day_key=?::date",user,habit,day);
        String source=found.isEmpty()?Json.id():found.getFirst().asString();
        if(found.isEmpty()) db.execute("insert into habit_day_states(user_id,id,habit_id,day_key,done,revision) values(?::uuid,?::uuid,?::uuid,?::date,false,?::bigint)",user,source,habit,day,revision);
        if(negative) recordNegative(user,command,source,op,occurred,revision);
        boolean done=negative?command.path("status").asString().equals("resisted"):contribution?quantities.record(user,habit,day,command,occurred,now,revision):recordBinary(user,command,source,op,occurred,revision);
        // Q301: XP follows the same due days as the streak. A fulfilled day before a new series belongs to the old one, so only
        // the days from a current archiving are not due.
        boolean frozen=existing.path("archived").asBoolean()
            &&!requested.isBefore(logicalDay(Instant.parse(existing.path("archivedAt").asString()),profileTimeContext));
        boolean due=!frozen&&Schedules.of(db,user,habit).dueOnHabitDay(habit,requested);
        // Q133: a relapse never reverses the XP of an earlier `resisted`, so gamification only hears about the days that earn it.
        if(negative) {if(done&&due) publishDay(user,source,day,true,true,revision,op,now);return;}
        // A fulfilment that arrives for a frozen day earns nothing, and never takes back what the day had already earned.
        if(done&&frozen) db.execute("update habit_day_states set done=true,revision=?::bigint where user_id=?::uuid and id=?::uuid",revision,user,source);
        else publishDay(user,source,day,done,due,revision,op,now);
    }

    /**
     * REQ-HAB-007 / Q323–Q325: a habit without any record, undone ones included (Q324), takes another type, unit and rule as if
     * created again. It exists from the correction's own day, so what the device records offline before the acceptance is kept,
     * and its series starts on the logical day of acceptance, like a reactivation. Rules accepted before are superseded by
     * {@code type_revision}, whatever day they were due to start on.
     */
    private void correctType(String user,String habit,JsonNode existing,JsonNode command,String occurred,Instant acceptedAt,JsonNode profileTimeContext,String revision) {
        if(!db.rows("select to_jsonb(id) from habit_day_states where user_id=?::uuid and habit_id=?::uuid limit 1",user,habit).isEmpty())
            throw new BusinessFailure("habit_type_locked");
        LocalDate previousStart=LocalDate.parse(existing.path("start").asString()),accepted=logicalDay(acceptedAt,profileTimeContext);
        LocalDate series=accepted.isBefore(previousStart)?previousStart:accepted,start=logicalDay(Instant.parse(occurred),command.path("timeContext"));
        if(start.isBefore(previousStart)) start=previousStart;
        if(start.isAfter(series)) start=series;
        String habitType=command.path("habitType").asString(),scheduleKind=command.path("scheduleKind").asString(),unit=unit(command),now=acceptedAt.toString();
        db.execute("""
            update habits set type=?,unit=?,schedule_kind=?,start_day_key=?::date,series_start_day_key=?::date,type_start_day_key=?::date,
            type_corrected_at=?::timestamptz,type_revision=?::bigint,revision=?::bigint,updated_at=?::timestamptz where user_id=?::uuid and id=?::uuid
            """,habitType,unit,scheduleKind,start.toString(),series.toString(),series.toString(),occurred,revision,revision,now,user,habit);
        if(habitType.equals("quantitative")||!scheduleKind.equals("daily"))
            quantities.insertRule(user,habit,start.toString(),command.path("targetAmount").asString(null),command,occurred,now,revision);
        events.publishEvent(new HabitTypeCorrected(user,habit));
        events.publishEvent(new HabitScheduleChanged(user,start.toString(),revision));
    }

    /** Q133/Q312: `resisted` and `relapse` are exclusive on the day and the last accepted record prevails; every one stays as a fact. */
    private void recordNegative(String user,JsonNode command,String source,String op,String occurred,String revision) {
        String status=command.path("status").asString();
        db.execute("""
            insert into habit_binary_facts(user_id,operation_id,habit_day_id,kind,occurred_at,time_context,accepted_revision,source)
            values(?::uuid,?::uuid,?::uuid,?,?::timestamptz,?::jsonb,?::bigint,'manual')
            """,user,op,source,status,occurred,command.path("timeContext").toString(),revision);
        db.execute("update habit_day_states set status=?,done=?::boolean,revision=?::bigint where user_id=?::uuid and id=?::uuid",
            status,Boolean.toString(status.equals("resisted")),revision,user,source);
    }

    /**
     * Q302/Q304/Q318: no record is made while the habit is archived, and one made after a reactivation starts at the new
     * series. A record made offline before the archiving is still accepted. The three instants come from client clocks.
     */
    private static boolean recordableInSeries(JsonNode habit,Instant at,LocalDate day,JsonNode timeContext) {
        var reactivated=habit.path("reactivatedAt").isNull()?null:Instant.parse(habit.path("reactivatedAt").asString());
        boolean beforeReactivation=reactivated!=null&&at.isBefore(reactivated);
        if(!habit.path("archivedAt").isNull()&&at.isAfter(Instant.parse(habit.path("archivedAt").asString()))
            &&(habit.path("archived").asBoolean()||beforeReactivation)) return false;
        if(habit.path("series").isNull()||beforeReactivation) return true;
        LocalDate series=LocalDate.parse(habit.path("series").asString());
        if(!day.isBefore(series)) return true;
        // The series starts on the logical day of acceptance (Q301). Until then, a device that reactivated offline records its
        // own days; without the instant of the reactivation only the logical day of the record is known (Q309).
        return logicalDay(at,timeContext).isBefore(series)&&(reactivated==null||!day.isBefore(logicalDay(reactivated,timeContext)));
    }

    private void publishDay(String user,String source,String day,boolean done,boolean due,String revision,String op,String now) {
        db.execute("update habit_day_states set done=?::boolean,revision=?::bigint where user_id=?::uuid and id=?::uuid",Boolean.toString(done),revision,user,source);
        String habit=habitOf(user,source);
        int quota=Schedules.of(db,user,habit).weeklyQuota(habit,LocalDate.parse(day));
        events.publishEvent(new HabitChanged(user,source,day,done&&due,dueCount(user,day),revision,op,now,quota,
            quota>0?quantities.weekSources(user,habit,day,source):List.of()));
    }

    /**
     * Q134/Q298/Q301: archiving and reactivating keep their client instants; reactivating needs a free title among active habits
     * and starts a new series on the logical day of acceptance. Each instant is at least the one it supersedes plus 1 µs, so
     * the last accepted change prevails when device clocks diverge (Q318). Either way the due habits of today change for the
     * daily XP cap.
     */
    private void archive(String user,String habit,JsonNode archivedAt,String occurred,Instant acceptedAt,JsonNode profileTimeContext,String revision) {
        var current=db.one("select jsonb_build_object('archived',"+ARCHIVED+",'title',title) from habits where user_id=?::uuid and id=?::uuid",user,habit);
        boolean archived=current.path("archived").asBoolean();
        if(!archivedAt.isNull()) {
            Instant at=Instant.parse(archivedAt.asString());
            if(at.isAfter(acceptedAt.plusSeconds(86400))) throw new BusinessFailure("day_invalid");
            if(archived) return;
            db.execute("update habits set archived_at=greatest(?::timestamptz,reactivated_at+interval '1 microsecond') where user_id=?::uuid and id=?::uuid",at.toString(),user,habit);
        } else {
            if(!archived) return;
            ensureTitle(user,current.path("title").asString(),habit);
            db.execute("update habits set reactivated_at=greatest(?::timestamptz,archived_at+interval '1 microsecond'),series_start_day_key=?::date where user_id=?::uuid and id=?::uuid",
                occurred,logicalDay(acceptedAt,profileTimeContext).toString(),user,habit);
        }
        events.publishEvent(new HabitScheduleChanged(user,logicalDay(acceptedAt,profileTimeContext).toString(),revision));
    }

    /** Q301: the logical day each reactivated habit restarted its series. */
    public java.util.Map<String,LocalDate> seriesStarts(String user) {
        var starts=new HashMap<String,LocalDate>();
        db.rows("select jsonb_build_object('id',id,'day',series_start_day_key) from habits where user_id=?::uuid and deleted_at is null and series_start_day_key is not null",user)
            .forEach(row->starts.put(row.path("id").asString(),LocalDate.parse(row.path("day").asString())));
        return starts;
    }

    private String habitOf(String user,String source) {
        return db.one("select to_jsonb(habit_id) from habit_day_states where user_id=?::uuid and id=?::uuid",user,source).asString();
    }

    private boolean recordBinary(String user,JsonNode command,String source,String op,String occurred,String revision) {
        String type=command.path("type").asString();
        // One query and one insert for all observed undos (up to 4096), instead of one round trip per ID.
        String undos=command.path("observedUndoIds").toString();
        if(type.equals("habit.mark")&&!command.path("observedUndoIds").isEmpty()&&db.one("""
            select to_jsonb(count(*)) from habit_binary_facts where user_id=?::uuid and habit_day_id=?::uuid and kind='unmark'
            and operation_id in (select value::uuid from jsonb_array_elements_text(?::jsonb))
            """,user,source,undos).asInt()!=command.path("observedUndoIds").size()) throw new BusinessFailure("resource_inaccessible");
        String kind=type.equals("habit.mark")?"mark":"unmark";
        if(!kind.equals("mark")&&db.one("select to_jsonb(count(*)) from habit_binary_facts where user_id=?::uuid and habit_day_id=?::uuid and kind='unmark'",user,source).asInt()>=4096) throw new BusinessFailure("context_limit_reached");
        String origin=kind.equals("mark")?command.path("source").asString("manual"):"manual";
        db.execute("""
            insert into habit_binary_facts(user_id,operation_id,habit_day_id,kind,occurred_at,time_context,accepted_revision,source)
            values(?::uuid,?::uuid,?::uuid,?,?::timestamptz,?::jsonb,?::bigint,?)
            """,user,op,source,kind,occurred,command.path("timeContext").toString(),revision,origin);
        if(kind.equals("mark")&&!command.path("observedUndoIds").isEmpty()) db.execute("""
            insert into habit_mark_context(user_id,habit_day_id,mark_operation_id,undo_operation_id)
            select ?::uuid,?::uuid,?::uuid,value::uuid from jsonb_array_elements_text(?::jsonb)
            """,user,source,op,undos);
        return db.one("""
            select to_jsonb(exists(select 1 from habit_binary_facts m where m.user_id=?::uuid and m.habit_day_id=?::uuid and m.kind='mark'
            and not exists(select 1 from habit_binary_facts u where u.user_id=m.user_id and u.habit_day_id=m.habit_day_id and u.kind='unmark'
            and not exists(select 1 from habit_mark_context c where c.user_id=m.user_id and c.habit_day_id=m.habit_day_id
            and c.mark_operation_id=m.operation_id and c.undo_operation_id=u.operation_id))))
            """,user,source).asBoolean();
    }
    /** Active habits started by the day and due on it under their rule in force, for the daily XP cap. */
    public int dueCount(String user,String day) {
        var schedules=Schedules.of(db,user);LocalDate date=LocalDate.parse(day);
        return (int)db.rows("""
            select to_jsonb(id) from habits where user_id=?::uuid and deleted_at is null and not %s and start_day_key<=?::date
            """.formatted(ARCHIVED),user,day).stream().filter(id->schedules.dueOnHabitDay(id.asString(),date)).count();
    }
    public static LocalDate logicalDay(Instant instant,JsonNode context) {return LogicalDay.of(instant,context);}
    public static String key(String title) {
        return TitleKey.of(title);
    }
    private static String title(String title) {
        String normalized=Normalizer.normalize(title,Normalizer.Form.NFC).strip();
        if(normalized.isBlank()||normalized.codePointCount(0,normalized.length())>120) throw new BusinessFailure("validation_failed");
        return normalized;
    }
    private void ensureTitle(String user,String title,String except) {
        if(!db.rows("select to_jsonb(id) from habits where user_id=?::uuid and title_key=? and id<>?::uuid and deleted_at is null and not "+ARCHIVED,user,key(title),except).isEmpty())
            throw new BusinessFailure("title_unavailable");
    }
    /** The unit of a quantitative habit, or null for the other types. */
    private static String unit(JsonNode command) {
        if(!command.path("habitType").asString().equals("quantitative")) return null;
        String unit=Normalizer.normalize(command.path("unit").asString(),Normalizer.Form.NFC).strip();
        if(unit.isBlank()||unit.codePointCount(0,unit.length())>20) throw new BusinessFailure("validation_failed");
        return unit;
    }
    private static String nullable(JsonNode node,String field) {return node.path(field).isNull()?null:node.path(field).asString();}
    private String reminderTimes(JsonNode command) {
        var times=command.path("reminderTimes");
        if(times.isMissingNode()) return "[]";
        var values=new ArrayList<String>();
        times.forEach(value->values.add(value.asString()));
        if(!validator.validate(new ReminderTimes(values)).isEmpty()) throw new BusinessFailure("validation_failed");
        return times.toString();
    }
    /** REQ-CTA-011 (Q350): erases every habit row of a deleted account, inside the purge's tenant transaction. */
    public void purge(String user) {
        for(String table:List.of("habit_mark_context","habit_binary_facts","habit_contributions","habit_rules","habit_day_states","habits"))
            db.execute("delete from "+table+" where user_id=?::uuid",user);
    }
    public List<Entity> projections(String user) {
        return projections(user,null);
    }
    public List<Entity> projections(String user,String revision) {
        var result=new ArrayList<Entity>();
        // With a revision, only the rows that revision wrote: the push reads its own changes, not the whole account.
        String filter=revision==null?"":" and revision=?::bigint";
        String[] args=revision==null?new String[]{user}:new String[]{user,revision};
        db.rows("""
            select jsonb_build_object('habitId',id,'title',title,'habitType',type,'scheduleKind',schedule_kind,'startDayKey',start_day_key,
            'creationTimeContext',creation_time_context,'iconKey',icon,'colorToken',color,'sortOrder',sort_order,'reminderTimes',reminder_times,
            'createdAt',to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'updatedAt',to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'deletedAt',null,'revision',revision::text)
            || case when type='quantitative' then jsonb_build_object('unit',unit) else '{}'::jsonb end
            || case when %s then jsonb_build_object('archivedAt',to_char(archived_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) else '{}'::jsonb end
            || case when archived_at is not null and not %s then jsonb_build_object('previousArchivedAt',to_char(archived_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) else '{}'::jsonb end
            || case when series_start_day_key is null then '{}'::jsonb else jsonb_build_object('seriesStartDayKey',series_start_day_key) end
            || case when type_revision is null then '{}'::jsonb else jsonb_build_object('typeStartDayKey',type_start_day_key,'typeRevision',type_revision::text) end
            from habits where user_id=?::uuid and deleted_at is null%s
            """.formatted(ARCHIVED,ARCHIVED,filter),args).forEach(v->result.add(new Entity("habit",v)));
        db.rows("""
            select jsonb_build_object('habitDayId',d.id,'habitId',d.habit_id,'dayKey',d.day_key,'done',d.done,'revision',d.revision::text,
            'knownUndoIds',coalesce((select jsonb_agg(f.operation_id order by f.operation_id) from habit_binary_facts f
            where f.user_id=d.user_id and f.habit_day_id=d.id and f.kind='unmark'),'[]'::jsonb))
            || case when d.status is null then '{}'::jsonb else jsonb_build_object('status',d.status) end
            from habit_day_states d where d.user_id=?::uuid%s
            """.formatted(filter.replace("revision","d.revision")),args).forEach(v->result.add(new Entity("habitDay",v)));
        quantities.appendProjections(user,revision,result);
        db.rows("""
            select jsonb_build_object('entityKind','habit','entityId',h.id,
            'deletedAt',to_char(h.deleted_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'revision',d.deleted_revision::text)
            from sync_deleted_ids d join habits h on h.user_id=d.user_id and h.id=d.entity_id
            where d.user_id=?::uuid and d.entity_kind='habit' and h.deleted_at is not null%s
            """.formatted(filter.replace("revision","d.deleted_revision")),args).forEach(v->result.add(new Entity("tombstone",v)));
        return result;
    }
}
