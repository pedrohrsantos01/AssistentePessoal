package dev.ritmo.tasks;
import dev.ritmo.shared.BusinessFailure;
import dev.ritmo.shared.Json;
import dev.ritmo.shared.Sql;
import dev.ritmo.tasks.domain.Recurrence;
import dev.ritmo.tasks.domain.SeriesEndReason;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import tools.jackson.databind.JsonNode;

/**
 * Task series of issue 07 (REQ-TAR-005/005a, Q101–Q106, Q177, Q193, Q194): one open occurrence at a time, the
 * successor generated in the transaction of the completion or skip from the template fields of the series.
 * Every statement filters by the account (CLAUDE §5 layer 1). Internal to the tasks module.
 */
final class Series {
    private static final DateTimeFormatter MINUTES=DateTimeFormatter.ofPattern("HH:mm");
    private final Sql db;
    Series(Sql db) {this.db=db;}

    /** Engine failures are validation failures of the command. */
    static Recurrence.Rule rule(String rrule,LocalDate anchor) {
        try {
            var rule=Recurrence.parse(rrule);
            first(anchor,rule);
            return rule;
        } catch(Recurrence.RecurrenceException e) {throw new BusinessFailure("validation_failed");}
    }
    /**
     * Q222 (16/11/2026): position 1 is the first date on or after the anchor that matches the rule. A rule without any
     * such date (UNTIL before it) cannot start a series.
     */
    static LocalDate first(LocalDate anchor,Recurrence.Rule rule) {
        return Recurrence.dateOf(anchor,rule,1).orElseThrow(()->new BusinessFailure("validation_failed"));
    }
    /**
     * Q222: when the anchor does not match the rule, the open occurrence becomes position 1 and its deadline moves to
     * that date, keeping the local due time of the template ({@code null} for a date-only deadline).
     */
    void moveDue(String user,String task,LocalDate date,String dueTime,ZoneId zone) {
        String dueDate=dueTime==null?date.toString():null,dueAt=dueTime==null?null:Recurrence.dueAt(date,LocalTime.parse(dueTime),zone).toString();
        db.execute("update tasks set due_date=?::date,due_at=?::timestamptz where user_id=?::uuid and id=?::uuid",dueDate,dueAt,user,task);
    }
    static ZoneId zone(JsonNode timeContext) {
        try {return Recurrence.zone(timeContext.path("timezone").asString());}
        catch(Recurrence.RecurrenceException e) {throw new BusinessFailure("validation_failed");}
    }
    /** The first occurrence of a series is due on the anchor (Q105): a civil date, or an instant on that local date. */
    static String dueTime(String dueDate,String dueAt,LocalDate anchor,ZoneId zone) {
        if(dueDate==null&&dueAt==null) throw new BusinessFailure("validation_failed");
        Instant instant=dueAt==null?null:Instant.parse(dueAt);
        if(!Recurrence.anchorFor(dueDate==null?null:LocalDate.parse(dueDate),instant,zone,anchor).equals(anchor)) throw new BusinessFailure("validation_failed");
        return instant==null?null:LocalTime.ofInstant(instant,zone).format(MINUTES);
    }
    void requireNewId(String user,String series) {
        if(!db.rows("select to_jsonb(id) from task_series where user_id=?::uuid and id=?::uuid",user,series).isEmpty()) throw new BusinessFailure("id_content_conflict");
    }
    /** Creates the series whose template is the occurrence as it stands now (Q193): fields, tags and active subtasks. */
    void create(String user,String series,LocalDate anchor,Recurrence.Rule rule,String task,String dueTime,ZoneId zone,String now,String revision) {
        // Q222: the series is stored from its position 1, so the anchor is always an occurrence of the rule.
        var first=first(anchor,rule);
        if(!first.equals(anchor)) {moveDue(user,task,first,dueTime,zone);anchor=first;}
        db.execute("""
            insert into task_series(user_id,id,rrule,anchor_date,until_date,count,template_title,template_notes,template_priority,template_tag_ids,
            template_due_time,template_subtasks,created_at,updated_at,revision)
            select t.user_id,?::uuid,?,?::date,?::date,?::int,t.title,t.notes,t.priority,
            coalesce((select array_agg(g.tag_id order by g.tag_id) from task_tags g where g.user_id=t.user_id and g.task_id=t.id),'{}'),
            ?::time,coalesce((select jsonb_agg(s.title order by s.sort_order,s.created_at,s.id) from tasks s
              where s.user_id=t.user_id and s.parent_id=t.id and s.deleted_at is null),'[]'::jsonb),?::timestamptz,?::timestamptz,?::bigint
            from tasks t where t.user_id=?::uuid and t.id=?::uuid
            """,series,Recurrence.format(rule),anchor.toString(),rule.until()==null?null:rule.until().toString(),
            rule.count()==null?null:rule.count().toString(),dueTime,now,now,revision,user,task);
        db.execute("update tasks set series_id=?::uuid,series_position=1 where user_id=?::uuid and id=?::uuid",series,user,task);
    }
    /**
     * Q103 / Q106: the series stops generating; its occurrences stay. Returns false when it was already ended. Q243: the
     * reason is {@code split} ("esta e as próximas") or {@code ended} (series.end). A split of the occurrence left in a
     * series already ended by "Não repete" still moves it out, so the reason becomes {@code split} (ended_at stays).
     */
    boolean end(String user,String series,SeriesEndReason reason,String now,String revision) {
        var ended=db.one("select to_jsonb(ended_at is not null) from task_series where user_id=?::uuid and id=?::uuid and deleted_at is null",user,series);
        if(ended.asBoolean()) {
            if(reason==SeriesEndReason.SPLIT) db.execute("""
                update task_series set end_reason='split',updated_at=?::timestamptz,revision=?::bigint
                where user_id=?::uuid and id=?::uuid and end_reason is distinct from 'split'
                """,now,revision,user,series);
            return false;
        }
        db.execute("update task_series set ended_at=?::timestamptz,end_reason=?,updated_at=?::timestamptz,revision=?::bigint where user_id=?::uuid and id=?::uuid",now,reason.wire(),now,revision,user,series);
        return true;
    }
    /**
     * Generates the occurrence after {@code position} (edge cases 2, 3, 15): from the scheduled position, skipping
     * the positions whose civil date is before {@code today}, inheriting the template (Q104/Q193) with reopened
     * subtasks and {@code generated_untouched} (Q102). Returns true when another device already generated that
     * position (Q194: reconciled; the client ids are then unused). An ended or exhausted series generates nothing.
     */
    boolean successor(String user,String series,int position,boolean reminder,LocalDate today,ZoneId zone,JsonNode successorId,JsonNode subtaskIds,
        String createdAt,String now,String revision) {
        var row=db.one("""
            select jsonb_build_object('rrule',rrule,'anchor',anchor_date,'ended',ended_at is not null,'title',template_title,'notes',template_notes,
            'priority',template_priority,'tags',to_jsonb(template_tag_ids),'time',to_char(template_due_time,'HH24:MI'),'subtasks',template_subtasks)
            from task_series where user_id=?::uuid and id=?::uuid
            """,user,series);
        if(row.path("ended").asBoolean()) return false;
        // Q195 (issue 08): redoing the completion after an accepted undo restores the withdrawn successor, same row,
        // id and position, still untouched; never a second position. A client id other than the restored one is reconciled.
        var withdrawn=db.rows("""
            select to_jsonb(id) from tasks where user_id=?::uuid and series_id=?::uuid and series_position>?::int and parent_id is null
            and withdrawn_at is not null and deleted_at is null order by series_position limit 1 for update
            """,user,series,Integer.toString(position));
        if(!withdrawn.isEmpty()) {
            String restored=withdrawn.getFirst().asString();
            db.execute("""
                update tasks set withdrawn_at=null,updated_at=?::timestamptz,revision=?::bigint
                where user_id=?::uuid and (id=?::uuid or parent_id=?::uuid) and withdrawn_at is not null
                """,now,revision,user,restored,restored);
            return !(successorId.isString()&&successorId.asString().equals(restored));
        }
        var anchor=LocalDate.parse(row.path("anchor").asString());
        var next=Recurrence.next(anchor,Recurrence.parse(row.path("rrule").asString()),position,today);
        if(next.isEmpty()) return false;
        int target=next.get().position();
        if(!db.rows("select to_jsonb(id) from tasks where user_id=?::uuid and series_id=?::uuid and series_position=?::int",user,series,Integer.toString(target)).isEmpty()) return true;
        String task=successorId.isString()?successorId.asString():Json.id();
        var subtasks=new ArrayList<String>();
        for(int index=0;index<row.path("subtasks").size();index++) subtasks.add(index<subtaskIds.size()?subtaskIds.get(index).asString():Json.id());
        var successors=concat(task,subtasks);
        // The successor task and its subtasks need distinct IDs; a repeat would fail the whole push on the primary key.
        if(new java.util.HashSet<>(successors).size()!=successors.size()) throw new BusinessFailure("validation_failed");
        for(String id:successors) unused(user,id);
        var date=next.get().date();String dueDate=null,dueAt=null;
        if(row.path("time").isString()) dueAt=Recurrence.dueAt(date,LocalTime.parse(row.path("time").asString()),zone).toString();
        else dueDate=date.toString();
        db.execute("""
            insert into tasks(user_id,id,title,notes,status,priority,due_date,due_at,series_id,series_position,generated_untouched,reminder_enabled,
            sort_order,created_at,updated_at,revision)
            values(?::uuid,?::uuid,?,?,'todo',?,?::date,?::timestamptz,?::uuid,?::int,true,?::boolean,0,?::timestamptz,?::timestamptz,?::bigint)
            """,user,task,row.path("title").asString(),row.path("notes").isString()?row.path("notes").asString():null,row.path("priority").asString(),
            dueDate,dueAt,series,Integer.toString(target),Boolean.toString(reminder),createdAt,now,revision);
        // A tag deleted since the template was saved leaves the set (spec/06 §8.3).
        for(var tag:row.path("tags")) db.execute("""
            insert into task_tags(user_id,task_id,tag_id) select ?::uuid,?::uuid,id from tags where user_id=?::uuid and id=?::uuid and deleted_at is null
            """,user,task,user,tag.asString());
        for(int index=0;index<subtasks.size();index++) db.execute("""
            insert into tasks(user_id,id,title,status,priority,parent_id,reminder_enabled,sort_order,created_at,updated_at,revision)
            values(?::uuid,?::uuid,?,'todo','none',?::uuid,true,?::int,?::timestamptz,?::timestamptz,?::bigint)
            """,user,subtasks.get(index),row.path("subtasks").get(index).asString(),task,Integer.toString(index),createdAt,now,revision);
        return false;
    }
    private static List<String> concat(String first,List<String> rest) {var all=new ArrayList<String>();all.add(first);all.addAll(rest);return all;}
    private void unused(String user,String task) {
        if(!db.rows("select to_jsonb(entity_id) from sync_deleted_ids where user_id=?::uuid and entity_kind='task' and entity_id=?::uuid",user,task).isEmpty()
            ||!db.rows("select to_jsonb(id) from tasks where user_id=?::uuid and id=?::uuid",user,task).isEmpty()) throw new BusinessFailure("id_content_conflict");
    }
    /** Q101: a tag deleted in the account leaves every template too. */
    void dropTag(String user,String tag,String now,String revision) {
        db.execute("""
            update task_series set template_tag_ids=array_remove(template_tag_ids,?::uuid),updated_at=?::timestamptz,revision=?::bigint
            where user_id=?::uuid and ?::uuid=any(template_tag_ids)
            """,tag,now,revision,user,tag);
    }
    /** Pull kind `taskSeries` (spec/06 §8.2): rule, anchor, end and template fields. */
    List<JsonNode> projections(String user,String revision,String instant) {
        String filter=revision==null?"":" and s.revision=?::bigint";
        String[] args=revision==null?new String[]{user}:new String[]{user,revision};
        return db.rows("""
            select jsonb_build_object('seriesId',s.id,'rrule',s.rrule,'anchorDate',s.anchor_date,'untilDate',s.until_date,'count',s.count,
            'endedAt',to_char(s.ended_at at time zone 'UTC',%1$s),'endReason',s.end_reason,'templateTitle',s.template_title,'templateNotes',s.template_notes,
            'templatePriority',s.template_priority,'templateTagIds',to_jsonb(s.template_tag_ids),'templateDueTime',to_char(s.template_due_time,'HH24:MI'),
            'templateSubtasks',s.template_subtasks,'createdAt',to_char(s.created_at at time zone 'UTC',%1$s),
            'updatedAt',to_char(s.updated_at at time zone 'UTC',%1$s),'deletedAt',null,'revision',s.revision::text)
            from task_series s where s.user_id=?::uuid and s.deleted_at is null%2$s
            """.formatted(instant,filter),args);
    }
}
