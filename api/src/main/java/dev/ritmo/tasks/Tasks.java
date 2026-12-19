package dev.ritmo.tasks;
import dev.ritmo.shared.BusinessFailure;
import dev.ritmo.shared.Entity;
import dev.ritmo.shared.LogicalDay;
import dev.ritmo.shared.Sql;
import dev.ritmo.shared.TitleKey;
import dev.ritmo.tasks.domain.ClientInstant;
import dev.ritmo.tasks.domain.SeriesEndReason;
import dev.ritmo.tasks.domain.TaskPriority;
import dev.ritmo.tasks.domain.TaskStatus;
import dev.ritmo.tasks.domain.TaskTitle;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

/**
 * Public API of the tasks module (spec/03, spec/06 §8): {@code task.create} (root task or subtask),
 * {@code task.patch}, {@code task.complete}, {@code task.uncomplete}, {@code task.delete}, {@code tag.*} and, since issue 07,
 * the series commands {@code task.skipOccurrence}, {@code series.split} and {@code series.end} (REQ-TAR-005).
 * Every statement filters by the account (CLAUDE §5 layer 1); RLS is the second layer.
 */
@Service
public class Tasks {
    private static final String INSTANT="'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'";
    private final Sql db; private final ApplicationEventPublisher events; private final Clock clock; private final Series series;
    public Tasks(@Qualifier("domainSql") Sql db,ApplicationEventPublisher events,Clock clock) {this.db=db;this.events=events;this.clock=clock;this.series=new Series(db);}
    public static boolean handles(String commandType) {
        return commandType.startsWith("task.")||commandType.startsWith("tag.")||commandType.startsWith("series.");
    }
    /**
     * Applies one command in the caller's transaction. Returns true when the command was reconciled with work another
     * device already did (Q194: the series position was already generated, the occurrence already skipped or the series
     * already ended); the receipt is then {@code reconciled} instead of {@code accepted} (spec/06 §8).
     */
    public boolean execute(String user,JsonNode operation,String revision,JsonNode profileTimeContext) {
        var command=operation.path("command");
        Instant acceptedAt=clock.instant();
        // Same tolerance as habits for the envelope instant; the task instants themselves are
        // never stored in the future (Q96), with the device clock tolerance of Q263 (Q265: also skip, cancel and undo).
        if(Instant.parse(operation.path("occurredAt").asString()).isAfter(acceptedAt.plusSeconds(86400))) throw new BusinessFailure("day_invalid");
        return switch(command.path("type").asString()) {
            case "task.create" -> {create(user,command,revision,profileTimeContext,acceptedAt);yield false;}
            case "task.complete" -> complete(user,operation,revision,profileTimeContext,acceptedAt);
            case "task.uncomplete" -> {uncomplete(user,operation,revision,acceptedAt);yield false;}
            case "task.patch" -> patch(user,operation,revision,profileTimeContext,acceptedAt);
            case "task.delete" -> {delete(user,operation,revision,acceptedAt);yield false;}
            case "task.skipOccurrence" -> skip(user,operation,revision,acceptedAt);
            case "series.split" -> {split(user,command,revision,profileTimeContext,acceptedAt);yield false;}
            case "series.end" -> !series.end(user,command.path("seriesId").asString(),SeriesEndReason.ENDED,acceptedAt.toString(),revision);
            case "tag.create" -> {createTag(user,command,revision,acceptedAt);yield false;}
            case "tag.patch" -> {patchTag(user,command,revision,acceptedAt);yield false;}
            case "tag.delete" -> {deleteTag(user,command,revision,acceptedAt);yield false;}
            default -> throw new BusinessFailure("validation_failed");
        };
    }
    private void create(String user,JsonNode command,String revision,JsonNode profileTimeContext,Instant acceptedAt) {
        String task=command.path("taskId").asString(),now=acceptedAt.toString();
        Instant created=clientInstant(Instant.parse(command.path("createdAt").asString()),acceptedAt);
        if(!db.rows("select to_jsonb(entity_id) from sync_deleted_ids where user_id=?::uuid and entity_kind='task' and entity_id=?::uuid",user,task).isEmpty()
            ||!db.rows("select to_jsonb(id) from tasks where user_id=?::uuid and id=?::uuid",user,task).isEmpty()) throw new BusinessFailure("id_content_conflict");
        if(!TaskTitle.counter(command.path("title").asString()).valid()) throw new BusinessFailure("validation_failed");
        String parent=nullable(command,"parentId");
        if(parent!=null) subtaskOf(user,parent,nullable(command,"dueDate")!=null||nullable(command,"dueAt")!=null);
        db.execute("""
            insert into tasks(user_id,id,title,notes,status,priority,due_date,due_at,parent_id,reminder_enabled,sort_order,created_at,updated_at,revision)
            values(?::uuid,?::uuid,?,?,'todo',?,?::date,?::timestamptz,?::uuid,?::boolean,?::int,?::timestamptz,?::timestamptz,?::bigint)
            """,user,task,TaskTitle.normalize(command.path("title").asString()),nullable(command,"notes"),command.path("priority").asString(),
            nullable(command,"dueDate"),nullable(command,"dueAt"),parent,Boolean.toString(command.path("reminderEnabled").asBoolean()),
            command.path("sortOrder").asString(),created.toString(),now,revision);
        tags(user,task,command.path("tagIds"));
        if(parent!=null) parentTouched(user,task,now,revision);
        var data=command.path("series");
        if(data.isObject()) {
            // REQ-TAR-005 / Q105: the first occurrence of a new series, due on the anchor; the template is this task (Q193).
            if(parent!=null) throw new BusinessFailure("validation_failed");
            String id=data.path("seriesId").asString();var anchor=LocalDate.parse(data.path("anchorDate").asString());
            series.requireNewId(user,id);
            var rule=Series.rule(data.path("rrule").asString(),anchor);
            var zone=Series.zone(profileTimeContext);
            String time=Series.dueTime(nullable(command,"dueDate"),nullable(command,"dueAt"),anchor,zone);
            series.create(user,id,anchor,rule,task,time,zone,now,revision);
        }
    }
    /** Q96 / Q263: a client instant up to {@link ClientInstant#TOLERANCE} ahead is stored as the acceptance; beyond, refused. */
    private static Instant clientInstant(Instant value,Instant acceptedAt) {
        return ClientInstant.accept(value,acceptedAt).orElseThrow(()->new BusinessFailure("day_invalid"));
    }
    /** Explicit mapping of {@code tasks.status} and {@code tasks.priority} read by {@link #existing} (CLAUDE §4: Java enum). */
    private static TaskStatus status(JsonNode current) {return TaskStatus.fromWire(current.path("status").asString());}
    private static TaskPriority priority(JsonNode current) {return TaskPriority.fromWire(current.path("priority").asString());}
    private JsonNode existing(String user,String task) {
        return db.one("""
            select jsonb_build_object('status',status,'priority',priority,'subtask',parent_id is not null,'seriesId',series_id,'position',series_position,
            'reminder',reminder_enabled,'createdAt',to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
            from tasks where user_id=?::uuid and id=?::uuid and deleted_at is null and withdrawn_at is null for update
            """,user,task);
    }
    /**
     * Q102 / REQ-TAR-005b (issue 08): a user change to a subtask is a change to its parent, so a generated successor
     * whose subtask was created, edited, completed or deleted is no longer untouched.
     */
    private void parentTouched(String user,String task,String now,String revision) {
        db.execute("""
            update tasks p set generated_untouched=false,updated_at=?::timestamptz,revision=?::bigint from tasks c
            where c.user_id=?::uuid and c.id=?::uuid and p.user_id=c.user_id and p.id=c.parent_id and p.generated_untouched
            """,now,revision,user,task);
    }
    private boolean complete(String user,JsonNode operation,String revision,JsonNode profileTimeContext,Instant acceptedAt) {
        var command=operation.path("command");
        String task=command.path("taskId").asString(),day=command.path("dayKey").asString(),now=acceptedAt.toString();
        var current=existing(user,task);TaskStatus status=status(current);
        Instant reported=Instant.parse(command.path("completedAt").asString()),completed=clientInstant(reported,acceptedAt);
        // The XP day is the logical day of the client completion (R4-Q18), at most one day ahead, as habits. It is checked
        // against the instant the client reported, from which the client derived it, not against the Q263 clamp.
        if(!LocalDate.parse(day).equals(LogicalDay.of(reported,command.path("timeContext")))
            ||LocalDate.parse(day).isAfter(LogicalDay.of(acceptedAt,profileTimeContext).plusDays(1))) throw new BusinessFailure("day_invalid");
        // A second completion of a done task (another device) keeps the first completed_at: one completion, one decision.
        db.execute("""
            update tasks set completed_at=case when status='done' then completed_at else ?::timestamptz end,
            completion_day_key=case when status='done' then completion_day_key else ?::date end,status='done',generated_untouched=false,
            updated_at=?::timestamptz,revision=?::bigint where user_id=?::uuid and id=?::uuid
            """,completed.toString(),day,now,revision,user,task);
        parentTouched(user,task,now,revision);
        events.publishEvent(new TaskCompletionChanged(user,task,priority(current),current.path("subtask").asBoolean(),
            Instant.parse(current.path("createdAt").asString()),completed,day,true,completed,revision,operation.path("operationId").asString(),now));
        if(!current.path("seriesId").isString()) return false;
        // Q194: the occurrence was completed by another device first, which generated the successor already.
        if(status==TaskStatus.DONE) return true;
        // Q241 (20/11/2026) / Q266 (21/11/2026): a canceled or skipped occurrence already generated its successor
        // (Q237, Q177); completing it (another device, offline) marks it done with normal XP and adds none.
        if(status==TaskStatus.CANCELED||status==TaskStatus.SKIPPED) return false;
        // REQ-TAR-005 / Q102 / Q104: the successor in the same transaction.
        return successor(user,current,command,command.path("timeContext"),reported,acceptedAt,now,revision);
    }
    /**
     * The one path that generates the successor of an occurrence closed by completion (Q102/Q104), skip (Q106/Q177) or
     * cancel (Q237), in the same transaction. Q198 / Q264 / Q265: "today" is the civil date of the instant the device
     * reported, in the context of the command, the same input the client projects with; the stored {@code createdAt} is
     * {@code min(device, acceptance)} (Q263). The caller has already refused an instant beyond the tolerance.
     */
    private boolean successor(String user,JsonNode current,JsonNode command,JsonNode timeContext,Instant reported,Instant acceptedAt,String now,String revision) {
        var zone=Series.zone(timeContext);
        return series.successor(user,current.path("seriesId").asString(),current.path("position").asInt(),current.path("reminder").asBoolean(),
            LocalDate.ofInstant(reported,zone),zone,command.path("successorTaskId"),command.path("successorSubtaskIds"),
            clientInstant(reported,acceptedAt).toString(),now,revision);
    }
    /**
     * Q106 / Q177: "Pular esta" keeps the position as {@code skipped}, without XP, and generates the next occurrence like a
     * completion at the instant of the intent. Skipping an occurrence another device already skipped is reconciled.
     */
    private boolean skip(String user,JsonNode operation,String revision,Instant acceptedAt) {
        var command=operation.path("command");
        String task=command.path("taskId").asString(),now=acceptedAt.toString();
        var current=existing(user,task);
        TaskStatus status=status(current);
        if(!current.path("seriesId").isString()) throw new BusinessFailure("validation_failed");
        if(status==TaskStatus.SKIPPED) return true;
        if(!status.open()) throw new BusinessFailure("validation_failed");
        // Q265: the instant of the intent follows Q263 like a completion; beyond the tolerance nothing changes.
        Instant reported=Instant.parse(operation.path("occurredAt").asString());clientInstant(reported,acceptedAt);
        db.execute("update tasks set status='skipped',generated_untouched=false,updated_at=?::timestamptz,revision=?::bigint where user_id=?::uuid and id=?::uuid",now,revision,user,task);
        return successor(user,current,command,command.path("timeContext"),reported,acceptedAt,now,revision);
    }
    /**
     * Q103: "esta e as próximas" ends the series of the open occurrence before its position and starts a new series on it,
     * with the rule edited on the client (which carries the remaining COUNT) and the occurrence as it stands as template
     * (Q193). The same command turns a task without series into the first occurrence of one (recurrence set on edit).
     */
    private void split(String user,JsonNode command,String revision,JsonNode profileTimeContext,Instant acceptedAt) {
        String task=command.path("taskId").asString(),id=command.path("seriesId").asString(),now=acceptedAt.toString();
        var current=existing(user,task);
        if(current.path("subtask").asBoolean()||!status(current).open()) throw new BusinessFailure("validation_failed");
        series.requireNewId(user,id);
        var anchor=LocalDate.parse(command.path("anchorDate").asString());
        var rule=Series.rule(command.path("rrule").asString(),anchor);
        var due=db.one("""
            select jsonb_build_object('dueDate',due_date,'dueAt',to_char(due_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
            from tasks where user_id=?::uuid and id=?::uuid
            """,user,task);
        var zone=Series.zone(profileTimeContext);
        String time=Series.dueTime(nullable(due,"dueDate"),nullable(due,"dueAt"),anchor,zone);
        if(current.path("seriesId").isString()) series.end(user,current.path("seriesId").asString(),SeriesEndReason.SPLIT,now,revision);
        series.create(user,id,anchor,rule,task,time,zone,now,revision);
        db.execute("update tasks set generated_untouched=false,updated_at=?::timestamptz,revision=?::bigint where user_id=?::uuid and id=?::uuid",now,revision,user,task);
    }
    /**
     * The successor rule of REQ-TAR-005b / Q195 for every way a closed occurrence becomes open again (uncomplete, or a
     * {@code task.patch} of the status from {@code done}/{@code canceled} to {@code todo}/{@code doing}): an untouched
     * successor is withdrawn with its subtasks; a used one refuses with {@code successor_in_use}. A series never has two
     * open occurrences. Without a series or a successor nothing happens.
     */
    private void releaseSuccessor(String user,JsonNode current,String now,String revision) {
        if(!current.path("seriesId").isString()) return;
        // The row lock serializes this check with a concurrent edit or completion of the successor.
        var later=db.rows("""
            select jsonb_build_object('id',id,'free',generated_untouched and deleted_at is null and status='todo') from tasks
            where user_id=?::uuid and series_id=?::uuid and series_position>?::int and withdrawn_at is null order by series_position limit 1 for update
            """,user,current.path("seriesId").asString(),Integer.toString(current.path("position").asInt()));
        if(later.isEmpty()) {
            // Q242 / Q243 (20/11/2026): series.split moved the successor to a new series and recorded end_reason 'split'.
            // The split is an edit of the successor, so reopening the previous occurrence is refused.
            if(db.one("select to_jsonb(end_reason is not distinct from 'split') from task_series where user_id=?::uuid and id=?::uuid",
                user,current.path("seriesId").asString()).asBoolean()) throw new BusinessFailure("successor_in_use");
            return;
        }
        if(!later.getFirst().path("free").asBoolean()) throw new BusinessFailure("successor_in_use");
        String successor=later.getFirst().path("id").asString();
        db.execute("""
            update tasks set withdrawn_at=?::timestamptz,updated_at=?::timestamptz,revision=?::bigint
            where user_id=?::uuid and (id=?::uuid or parent_id=?::uuid) and deleted_at is null
            """,now,now,revision,user,successor,successor);
    }
    /**
     * REQ-TAR-005b / Q195 (issue 08): undoing the completion of an occurrence whose successor was generated is accepted
     * only while the server still sees the successor untouched (Q102); the successor and its subtasks are then withdrawn
     * ({@code withdrawn_at}, no tombstone) in the same transaction. Otherwise the undo is refused with
     * {@code successor_in_use} and nothing changes: neither the later work nor the XP of the previous occurrence.
     */
    private void uncomplete(String user,JsonNode operation,String revision,Instant acceptedAt) {
        String task=operation.at("/command/taskId").asString(),now=acceptedAt.toString();
        var current=existing(user,task);
        // Q265: the undo instant follows Q263; it ends the 24 h window (Q95/Q196) at min(device, acceptance).
        Instant at=clientInstant(Instant.parse(operation.path("occurredAt").asString()),acceptedAt);
        boolean done=status(current)==TaskStatus.DONE;
        if(done) releaseSuccessor(user,current,now,revision);
        db.execute("""
            update tasks set status=case when status='done' then 'todo' else status end,completed_at=case when status='done' then null else completed_at end,
            completion_day_key=null,
            generated_untouched=case when status='done' then false else generated_untouched end,updated_at=?::timestamptz,revision=?::bigint where user_id=?::uuid and id=?::uuid
            """,now,revision,user,task);
        if(!done) return;
        parentTouched(user,task,now,revision);
        events.publishEvent(new TaskCompletionChanged(user,task,priority(current),current.path("subtask").asBoolean(),
            Instant.parse(current.path("createdAt").asString()),null,null,false,at,
            revision,operation.path("operationId").asString(),now));
    }
    // ---- Issue 04: subtasks, edition, deletion and tags (REQ-TAR-002/007/008, Q95, Q178, Q201). ----
    /** REQ-TAR-007/Q108/Q201: the parent is an active root task of the account, the subtask has no deadline, at most 50 per parent. */
    private void subtaskOf(String user,String parent,boolean due) {
        var found=db.rows("select to_jsonb(parent_id is not null) from tasks where user_id=?::uuid and id=?::uuid and deleted_at is null and withdrawn_at is null",user,parent);
        if(found.isEmpty()) throw new BusinessFailure("resource_inaccessible");
        if(found.getFirst().asBoolean()||due) throw new BusinessFailure("validation_failed");
        if(db.one("select to_jsonb(count(*)) from tasks where user_id=?::uuid and parent_id=?::uuid and deleted_at is null",user,parent).asInt()>=50)
            throw new BusinessFailure("validation_failed");
    }
    /**
     * Replaces the tag set of a task (Q108, LWW of the whole field). A tag deleted in this account leaves the set even when a
     * concurrent intent still names it (spec/06 §8.3, deletion wins); a tag unknown to the account is inaccessible.
     */
    private void tags(String user,String task,JsonNode tagIds) {
        db.execute("delete from task_tags where user_id=?::uuid and task_id=?::uuid",user,task);
        for(var node:tagIds) {
            String tag=node.asString();
            if(!db.rows("select to_jsonb(entity_id) from sync_deleted_ids where user_id=?::uuid and entity_kind='tag' and entity_id=?::uuid",user,tag).isEmpty()) continue;
            if(db.rows("select to_jsonb(id) from tags where user_id=?::uuid and id=?::uuid and deleted_at is null",user,tag).isEmpty())
                throw new BusinessFailure("resource_inaccessible");
            db.execute("insert into task_tags(user_id,task_id,tag_id) values(?::uuid,?::uuid,?::uuid)",user,task,tag);
        }
    }
    /** Reopening a done task by edition or deletion reverts its XP within 24 h of the granting completion (Q95/Q196), at {@code at}. */
    private void reopened(String user,String task,JsonNode current,JsonNode operation,String revision,String now,Instant at) {
        if(status(current)!=TaskStatus.DONE) return;
        events.publishEvent(new TaskCompletionChanged(user,task,priority(current),current.path("subtask").asBoolean(),
            Instant.parse(current.path("createdAt").asString()),null,null,false,at,
            revision,operation.path("operationId").asString(),now));
    }
    /**
     * Only the fields present change (LWW per field, edge case 9); a deleted or foreign task is inaccessible (edge case 10).
     * Returns true when the successor of a canceled occurrence was already generated by another device (Q194).
     */
    private boolean patch(String user,JsonNode operation,String revision,JsonNode profileTimeContext,Instant acceptedAt) {
        var command=operation.path("command");var patch=command.path("patch");
        String task=command.path("taskId").asString(),now=acceptedAt.toString();
        var current=existing(user,task);
        boolean subtask=current.path("subtask").asBoolean(),reconciled=false;
        TaskStatus previous=status(current),status;
        try {status=patch.has("status")?TaskStatus.fromWire(patch.path("status").asString()):previous;}
        catch(IllegalArgumentException e) {throw new BusinessFailure("validation_failed");}
        // Skipped occurrences belong to the series flow of issue 07.
        if(patch.has("status")&&previous==TaskStatus.SKIPPED) throw new BusinessFailure("validation_failed");
        boolean closed=previous.closed(),open=status.open();
        // Q237 / Q265: canceling the open occurrence of a series generates the next one at the instant of the intent,
        // which follows Q263; beyond the tolerance the whole patch is refused before any field changes.
        boolean cancelsOccurrence=patch.has("status")&&status==TaskStatus.CANCELED&&!closed&&current.path("seriesId").isString();
        Instant reported=Instant.parse(operation.path("occurredAt").asString());
        if(cancelsOccurrence) clientInstant(reported,acceptedAt);
        // Q272 / Q273 (21/11/2026): leaving done by edition (reopening to todo/doing, or canceling) follows Q263 too; its XP
        // reversal uses min(device, acceptance).
        Instant reversal=patch.has("status")&&previous==TaskStatus.DONE&&status!=TaskStatus.DONE?clientInstant(reported,acceptedAt):reported;
        // Reopening a closed occurrence follows the undo rule before any field changes (REQ-TAR-005b, spec invariant).
        if(closed&&open) releaseSuccessor(user,current,now,revision);
        if(patch.has("title")) {
            if(!TaskTitle.counter(patch.path("title").asString()).valid()) throw new BusinessFailure("validation_failed");
            db.execute("update tasks set title=? where user_id=?::uuid and id=?::uuid",TaskTitle.normalize(patch.path("title").asString()),user,task);
        }
        if(patch.has("notes")) db.execute("update tasks set notes=? where user_id=?::uuid and id=?::uuid",nullable(patch,"notes"),user,task);
        if(patch.has("priority")) db.execute("update tasks set priority=? where user_id=?::uuid and id=?::uuid",patch.path("priority").asString(),user,task);
        if(patch.has("reminderEnabled")) db.execute("update tasks set reminder_enabled=?::boolean where user_id=?::uuid and id=?::uuid",
            Boolean.toString(patch.path("reminderEnabled").asBoolean()),user,task);
        if(patch.has("sortOrder")) db.execute("update tasks set sort_order=?::int where user_id=?::uuid and id=?::uuid",patch.path("sortOrder").asString(),user,task);
        if(patch.has("dueDate")) {
            String date=nullable(patch,"dueDate"),at=nullable(patch,"dueAt");
            if(subtask&&(date!=null||at!=null)) throw new BusinessFailure("validation_failed");
            db.execute("update tasks set due_date=?::date,due_at=?::timestamptz where user_id=?::uuid and id=?::uuid",date,at,user,task);
        }
        if(patch.has("tagIds")) tags(user,task,patch.path("tagIds"));
        if(patch.has("status")) {
            db.execute("""
                update tasks set status=?,completed_at=case when ?='done' then null else completed_at end,completion_day_key=null where user_id=?::uuid and id=?::uuid
                """,status.wire(),previous.wire(),user,task);
            // Canceling or reopening a done task never grants and reverts within 24 h (Q95).
            reopened(user,task,current,operation,revision,now,reversal);
            // Q237 (16/11/2026): canceling the open occurrence of a series generates the next one, like "pular esta"
            // (Q177): at the instant of the intent, with the client ids and the time context of the command.
            if(cancelsOccurrence) reconciled=successor(user,current,command,
                command.path("timeContext").isObject()?command.path("timeContext"):profileTimeContext,reported,acceptedAt,now,revision);
        }
        // Q102: any user change clears generated_untouched, of the task and of the parent of a subtask (issue 08).
        db.execute("update tasks set generated_untouched=false,updated_at=?::timestamptz,revision=?::bigint where user_id=?::uuid and id=?::uuid",now,revision,user,task);
        parentTouched(user,task,now,revision);
        return reconciled;
    }
    /** Q178: the parent and its subtasks leave in the same revision, each with its tombstone; Q95 reverts the XP within 24 h. */
    private void delete(String user,JsonNode operation,String revision,Instant acceptedAt) {
        String task=operation.at("/command/taskId").asString(),now=acceptedAt.toString();
        var current=existing(user,task);
        // Q272 (21/11/2026): deleting a done task follows Q263; the XP reversal uses min(device, acceptance).
        Instant reported=Instant.parse(operation.path("occurredAt").asString());
        Instant at=status(current)==TaskStatus.DONE?clientInstant(reported,acceptedAt):reported;
        var ids=new ArrayList<String>();ids.add(task);
        db.rows("select to_jsonb(id) from tasks where user_id=?::uuid and parent_id=?::uuid and deleted_at is null",user,task).forEach(v->ids.add(v.asString()));
        for(String id:ids) {
            db.execute("update tasks set deleted_at=?::timestamptz,updated_at=?::timestamptz,revision=?::bigint where user_id=?::uuid and id=?::uuid",now,now,revision,user,id);
            db.execute("insert into sync_deleted_ids(user_id,entity_kind,entity_id,deleted_revision) values(?::uuid,'task',?::uuid,?::bigint)",user,id,revision);
        }
        parentTouched(user,task,now,revision);
        reopened(user,task,current,operation,revision,now,at);
    }
    private static String tagName(String name) {
        String normalized=TaskTitle.normalize(name);int length=normalized.codePointCount(0,normalized.length());
        if(length<1||length>40) throw new BusinessFailure("validation_failed");
        return normalized;
    }
    /** Q201: unique among the active tags of the account by the habits title_key normalization. */
    private void ensureTagName(String user,String name,String except) {
        if(!db.rows("select to_jsonb(id) from tags where user_id=?::uuid and name_key=? and id<>?::uuid and deleted_at is null",user,TitleKey.of(name),except).isEmpty())
            throw new BusinessFailure("title_unavailable");
    }
    private void createTag(String user,JsonNode command,String revision,Instant acceptedAt) {
        String tag=command.path("tagId").asString(),now=acceptedAt.toString();
        if(!db.rows("select to_jsonb(entity_id) from sync_deleted_ids where user_id=?::uuid and entity_kind='tag' and entity_id=?::uuid",user,tag).isEmpty()
            ||!db.rows("select to_jsonb(id) from tags where user_id=?::uuid and id=?::uuid",user,tag).isEmpty()) throw new BusinessFailure("id_content_conflict");
        String name=tagName(command.path("name").asString());ensureTagName(user,name,tag);
        db.execute("""
            insert into tags(user_id,id,name,name_key,color,created_at,updated_at,revision) values(?::uuid,?::uuid,?,?,?,?::timestamptz,?::timestamptz,?::bigint)
            """,user,tag,name,TitleKey.of(name),nullable(command,"colorToken"),now,now,revision);
    }
    private void patchTag(String user,JsonNode command,String revision,Instant acceptedAt) {
        String tag=command.path("tagId").asString();var patch=command.path("patch");
        db.one("select to_jsonb(id) from tags where user_id=?::uuid and id=?::uuid and deleted_at is null",user,tag);
        if(patch.has("name")) {
            String name=tagName(patch.path("name").asString());ensureTagName(user,name,tag);
            db.execute("update tags set name=?,name_key=? where user_id=?::uuid and id=?::uuid",name,TitleKey.of(name),user,tag);
        }
        if(patch.has("colorToken")) db.execute("update tags set color=? where user_id=?::uuid and id=?::uuid",nullable(patch,"colorToken"),user,tag);
        db.execute("update tags set updated_at=?::timestamptz,revision=?::bigint where user_id=?::uuid and id=?::uuid",acceptedAt.toString(),revision,user,tag);
    }
    /** REQ-TAR-008: the tag leaves every set in the same transaction; tasks are never deleted. */
    private void deleteTag(String user,JsonNode command,String revision,Instant acceptedAt) {
        String tag=command.path("tagId").asString(),now=acceptedAt.toString();
        db.one("select to_jsonb(id) from tags where user_id=?::uuid and id=?::uuid and deleted_at is null",user,tag);
        var tasks=db.rows("select to_jsonb(task_id) from task_tags where user_id=?::uuid and tag_id=?::uuid",user,tag);
        db.execute("delete from task_tags where user_id=?::uuid and tag_id=?::uuid",user,tag);
        for(var task:tasks) db.execute("update tasks set updated_at=?::timestamptz,revision=?::bigint where user_id=?::uuid and id=?::uuid and deleted_at is null",
            now,revision,user,task.asString());
        series.dropTag(user,tag,now,revision);
        db.execute("update tags set deleted_at=?::timestamptz,updated_at=?::timestamptz,revision=?::bigint where user_id=?::uuid and id=?::uuid",now,now,revision,user,tag);
        db.execute("insert into sync_deleted_ids(user_id,entity_kind,entity_id,deleted_revision) values(?::uuid,'tag',?::uuid,?::bigint)",user,tag,revision);
    }
    private static String nullable(JsonNode node,String field) {return node.path(field).isNull()||node.path(field).isMissingNode()?null:node.path(field).asString();}

    public List<LocalDate> streakDays(String user) {
        return db.rows("""
            select distinct to_jsonb(completion_day_key) from tasks where user_id=?::uuid and status='done'
             and deleted_at is null and withdrawn_at is null and completion_day_key is not null
            """,user).stream().map(value->LocalDate.parse(value.asString())).toList();
    }

    public List<LocalDate> principalCompletionDays(String user) {
        return db.rows("""
            select jsonb_build_object('day',completion_day_key) from tasks where user_id=?::uuid and status='done'
             and parent_id is null and deleted_at is null and withdrawn_at is null
            """,user).stream().map(row->row.path("day").isNull()?null:LocalDate.parse(row.path("day").asString())).toList();
    }

    /** Every task projection of the account. */
    /** REQ-CTA-011 (Q350): erases every task row of a deleted account, inside the purge's tenant transaction. */
    public void purge(String user) {
        for(String table:List.of("task_tags","tasks","tags","task_series")) db.execute("delete from "+table+" where user_id=?::uuid",user);
    }
    public List<Entity> projections(String user) {return projections(user,null);}
    /**
     * Projections changed at {@code revision} (all when null). Sync acknowledges with the entities of the
     * accepted revision only, so a large account does not rebuild every task per operation (issue 03).
     */
    public List<Entity> projections(String user,String revision) {
        var result=new ArrayList<Entity>();
        String filter=revision==null?"":" and t.revision=?::bigint";
        String[] args=revision==null?new String[]{user}:new String[]{user,revision};
        db.rows("""
            select jsonb_build_object('taskId',t.id,'title',t.title,'notes',t.notes,'status',t.status,'priority',t.priority,
            'dueDate',t.due_date,'dueAt',to_char(t.due_at at time zone 'UTC',%1$s),'parentId',t.parent_id,'seriesId',t.series_id,
            'seriesPosition',t.series_position,'generatedUntouched',t.generated_untouched,'reminderEnabled',t.reminder_enabled,
            'tagIds',coalesce((select jsonb_agg(g.tag_id order by g.tag_id) from task_tags g where g.user_id=t.user_id and g.task_id=t.id),'[]'::jsonb),
            'completedAt',to_char(t.completed_at at time zone 'UTC',%1$s),'completionDayKey',t.completion_day_key,
            'withdrawnAt',to_char(t.withdrawn_at at time zone 'UTC',%1$s),'sortOrder',t.sort_order,
            'createdAt',to_char(t.created_at at time zone 'UTC',%1$s),'updatedAt',to_char(t.updated_at at time zone 'UTC',%1$s),
            'deletedAt',null,'revision',t.revision::text)
            from tasks t where t.user_id=?::uuid and t.deleted_at is null%2$s
            """.formatted(INSTANT,filter),args).forEach(v->result.add(new Entity("task",v)));
        series.projections(user,revision,INSTANT).forEach(v->result.add(new Entity("taskSeries",v)));
        db.rows("""
            select jsonb_build_object('entityKind','task','entityId',t.id,'deletedAt',to_char(t.deleted_at at time zone 'UTC',%1$s),'revision',d.deleted_revision::text)
            -- Q271 (21/11/2026): a deleted series occurrence keeps its place in the tombstone (REQ-TAR-005b after a snapshot).
            || case when t.series_id is null then '{}'::jsonb else jsonb_build_object('seriesId',t.series_id,'seriesPosition',t.series_position) end
            from sync_deleted_ids d join tasks t on t.user_id=d.user_id and t.id=d.entity_id
            where d.user_id=?::uuid and d.entity_kind='task' and t.deleted_at is not null%2$s
            """.formatted(INSTANT,revision==null?"":" and d.deleted_revision=?::bigint"),args).forEach(v->result.add(new Entity("tombstone",v)));
        db.rows("""
            select jsonb_build_object('tagId',g.id,'name',g.name,'colorToken',g.color,'createdAt',to_char(g.created_at at time zone 'UTC',%1$s),
            'updatedAt',to_char(g.updated_at at time zone 'UTC',%1$s),'deletedAt',null,'revision',g.revision::text)
            from tags g where g.user_id=?::uuid and g.deleted_at is null%2$s
            """.formatted(INSTANT,revision==null?"":" and g.revision=?::bigint"),args).forEach(v->result.add(new Entity("tag",v)));
        db.rows("""
            select jsonb_build_object('entityKind','tag','entityId',g.id,'deletedAt',to_char(g.deleted_at at time zone 'UTC',%1$s),'revision',d.deleted_revision::text)
            from sync_deleted_ids d join tags g on g.user_id=d.user_id and g.id=d.entity_id
            where d.user_id=?::uuid and d.entity_kind='tag' and g.deleted_at is not null%2$s
            """.formatted(INSTANT,revision==null?"":" and d.deleted_revision=?::bigint"),args).forEach(v->result.add(new Entity("tombstone",v)));
        return result;
    }
}
