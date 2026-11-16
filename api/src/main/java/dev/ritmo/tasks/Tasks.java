package dev.ritmo.tasks;
import dev.ritmo.shared.BusinessFailure;
import dev.ritmo.shared.Entity;
import dev.ritmo.shared.LogicalDay;
import dev.ritmo.shared.Sql;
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
 * Public API of the tasks module (spec/03, spec/06 §8). Issue 03 accepts {@code task.create} (root task),
 * {@code task.complete} and {@code task.uncomplete}; the other commands of the contract stay rejected with
 * {@code validation_failed} until their slice issue (04: patch, delete, subtasks and tags).
 * Every statement filters by the account (CLAUDE §5 layer 1); RLS is the second layer.
 */
@Service
public class Tasks {
    private static final String INSTANT="'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'";
    private final Sql db; private final ApplicationEventPublisher events; private final Clock clock;
    public Tasks(@Qualifier("domainSql") Sql db,ApplicationEventPublisher events,Clock clock) {this.db=db;this.events=events;this.clock=clock;}
    public static boolean handles(String commandType) {
        return commandType.startsWith("task.")||commandType.startsWith("tag.");
    }
    public void execute(String user,JsonNode operation,String revision,JsonNode profileTimeContext) {
        var command=operation.path("command");
        Instant acceptedAt=clock.instant();
        // Same tolerance as habits for the envelope instant; the task instants themselves are never in the future (Q96).
        if(Instant.parse(operation.path("occurredAt").asString()).isAfter(acceptedAt.plusSeconds(86400))) throw new BusinessFailure("day_invalid");
        switch(command.path("type").asString()) {
            case "task.create" -> create(user,command,revision,acceptedAt);
            case "task.complete" -> complete(user,operation,revision,profileTimeContext,acceptedAt);
            case "task.uncomplete" -> uncomplete(user,operation,revision,acceptedAt);
            default -> throw new BusinessFailure("validation_failed");
        }
    }
    private void create(String user,JsonNode command,String revision,Instant acceptedAt) {
        String task=command.path("taskId").asString(),now=acceptedAt.toString();
        // Subtasks (parentId) belong to issue 04.
        if(!command.path("parentId").isNull()) throw new BusinessFailure("validation_failed");
        Instant created=Instant.parse(command.path("createdAt").asString());
        if(created.isAfter(acceptedAt)) throw new BusinessFailure("day_invalid");
        if(!db.rows("select to_jsonb(entity_id) from sync_deleted_ids where user_id=?::uuid and entity_kind='task' and entity_id=?::uuid",user,task).isEmpty()
            ||!db.rows("select to_jsonb(id) from tasks where user_id=?::uuid and id=?::uuid",user,task).isEmpty()) throw new BusinessFailure("id_content_conflict");
        if(!TaskTitle.counter(command.path("title").asString()).valid()) throw new BusinessFailure("validation_failed");
        db.execute("""
            insert into tasks(user_id,id,title,notes,status,priority,due_date,due_at,reminder_enabled,sort_order,created_at,updated_at,revision)
            values(?::uuid,?::uuid,?,?,'todo',?,?::date,?::timestamptz,?::boolean,?::int,?::timestamptz,?::timestamptz,?::bigint)
            """,user,task,TaskTitle.normalize(command.path("title").asString()),nullable(command,"notes"),command.path("priority").asString(),
            nullable(command,"dueDate"),nullable(command,"dueAt"),Boolean.toString(command.path("reminderEnabled").asBoolean()),
            command.path("sortOrder").asString(),created.toString(),now,revision);
        for(var tag:command.path("tagIds")) {
            if(db.rows("select to_jsonb(id) from tags where user_id=?::uuid and id=?::uuid and deleted_at is null",user,tag.asString()).isEmpty())
                throw new BusinessFailure("resource_inaccessible");
            db.execute("insert into task_tags(user_id,task_id,tag_id) values(?::uuid,?::uuid,?::uuid)",user,task,tag.asString());
        }
    }
    private JsonNode existing(String user,String task) {
        return db.one("""
            select jsonb_build_object('status',status,'priority',priority,'subtask',parent_id is not null,
            'createdAt',to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
            from tasks where user_id=?::uuid and id=?::uuid and deleted_at is null
            """,user,task);
    }
    private void complete(String user,JsonNode operation,String revision,JsonNode profileTimeContext,Instant acceptedAt) {
        var command=operation.path("command");
        String task=command.path("taskId").asString(),day=command.path("dayKey").asString(),now=acceptedAt.toString();
        var current=existing(user,task);
        // Occurrences skipped by "pular esta" are not completable (issue 07).
        if(current.path("status").asString().equals("skipped")) throw new BusinessFailure("validation_failed");
        Instant completed=Instant.parse(command.path("completedAt").asString());
        if(completed.isAfter(acceptedAt)) throw new BusinessFailure("day_invalid");
        // The XP day is the logical day of the client completion (R4-Q18), at most one day ahead, as habits.
        if(!LocalDate.parse(day).equals(LogicalDay.of(completed,command.path("timeContext")))
            ||LocalDate.parse(day).isAfter(LogicalDay.of(acceptedAt,profileTimeContext).plusDays(1))) throw new BusinessFailure("day_invalid");
        // A second completion of a done task (another device) keeps the first completed_at: one completion, one decision.
        db.execute("""
            update tasks set completed_at=case when status='done' then completed_at else ?::timestamptz end,status='done',
            updated_at=?::timestamptz,revision=?::bigint where user_id=?::uuid and id=?::uuid
            """,completed.toString(),now,revision,user,task);
        events.publishEvent(new TaskCompletionChanged(user,task,current.path("priority").asString(),current.path("subtask").asBoolean(),
            Instant.parse(current.path("createdAt").asString()),completed,day,true,completed,revision,operation.path("operationId").asString(),now));
    }
    private void uncomplete(String user,JsonNode operation,String revision,Instant acceptedAt) {
        String task=operation.at("/command/taskId").asString(),now=acceptedAt.toString();
        var current=existing(user,task);
        db.execute("""
            update tasks set status=case when status='done' then 'todo' else status end,completed_at=case when status='done' then null else completed_at end,
            updated_at=?::timestamptz,revision=?::bigint where user_id=?::uuid and id=?::uuid
            """,now,revision,user,task);
        if(!current.path("status").asString().equals("done")) return;
        events.publishEvent(new TaskCompletionChanged(user,task,current.path("priority").asString(),current.path("subtask").asBoolean(),
            Instant.parse(current.path("createdAt").asString()),null,null,false,Instant.parse(operation.path("occurredAt").asString()),
            revision,operation.path("operationId").asString(),now));
    }
    private static String nullable(JsonNode node,String field) {return node.path(field).isNull()||node.path(field).isMissingNode()?null:node.path(field).asString();}

    /** Every task projection of the account. */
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
            'completedAt',to_char(t.completed_at at time zone 'UTC',%1$s),'sortOrder',t.sort_order,
            'createdAt',to_char(t.created_at at time zone 'UTC',%1$s),'updatedAt',to_char(t.updated_at at time zone 'UTC',%1$s),
            'deletedAt',null,'revision',t.revision::text)
            from tasks t where t.user_id=?::uuid and t.deleted_at is null%2$s
            """.formatted(INSTANT,filter),args).forEach(v->result.add(new Entity("task",v)));
        db.rows("""
            select jsonb_build_object('entityKind','task','entityId',t.id,'deletedAt',to_char(t.deleted_at at time zone 'UTC',%1$s),'revision',d.deleted_revision::text)
            from sync_deleted_ids d join tasks t on t.user_id=d.user_id and t.id=d.entity_id
            where d.user_id=?::uuid and d.entity_kind='task' and t.deleted_at is not null%2$s
            """.formatted(INSTANT,revision==null?"":" and d.deleted_revision=?::bigint"),args).forEach(v->result.add(new Entity("tombstone",v)));
        return result;
    }
}
