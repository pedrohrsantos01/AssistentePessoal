package dev.ritmo.gamification;
import dev.ritmo.shared.*;
import dev.ritmo.habits.HabitChanged;
import dev.ritmo.habits.HabitDeleted;
import dev.ritmo.habits.HabitScheduleChanged;
import dev.ritmo.habits.Habits;
import dev.ritmo.tasks.TaskCompletionChanged;
import dev.ritmo.tasks.domain.TaskXp;
import java.time.Instant;
import java.util.List;
import java.util.ArrayList;
import org.springframework.stereotype.Service;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.event.EventListener;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Service
public class Gamification {
    private final Sql db; private final Habits habits;
    public Gamification(@Qualifier("domainSql") Sql db,Habits habits) {this.db=db;this.habits=habits;}
    @EventListener public void onHabitChanged(HabitChanged event) {
        if(!TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("xp_requires_domain_transaction");
        String user=event.userId(),source=event.habitDayId(),revision=event.revision();
        var decisions=db.rows("select jsonb_build_object('outcome',outcome,'grant',xp_event_id) from xp_award_decisions where user_id=?::uuid and source_type='habit_log' and source_id=?::uuid",user,source);
        if(decisions.isEmpty()&&!event.done()) return;
        int cost=0;String grant=null,transition=null;
        if(decisions.isEmpty()) {
            int consumed=db.rows("select to_jsonb(consumed) from xp_daily_budgets where user_id=?::uuid and day_key=?::date and module='habits'",user,event.dayKey()).stream().mapToInt(v->v.asInt()).findFirst().orElse(0);
            // Q280/Q284: a weekly quota holds N slots in acceptance order; a granted slot stays reserved after an undo.
            var week=Json.array();event.weekSources().forEach(week::add);
            boolean slot=event.weeklyQuota()==0||event.weekSources().isEmpty()||db.one("""
                select to_jsonb(count(*)) from xp_award_decisions where user_id=?::uuid and source_type='habit_log' and outcome='granted'
                and source_id::text in (select jsonb_array_elements_text(?::jsonb))
                """,user,week.toString()).asInt()<event.weeklyQuota();
            // Q31: award the nominal ten only when the whole prize fits.
            boolean awarded=slot&&consumed+10<=Math.max(150,15*event.dueHabits());
            if(awarded) {
                grant=Json.id();cost=10;transition="grant";
                db.execute("""
                    insert into xp_events(user_id,id,source_type,source_id,amount,day_key,module,budget_cost,active,revision)
                    values(?::uuid,?::uuid,'habit_log',?::uuid,10,?::date,'habits',10,true,?::bigint)
                    """,user,grant,source,event.dayKey(),revision);
            }
            db.execute("insert into xp_award_decisions(user_id,source_type,source_id,outcome,xp_event_id,revision) values(?::uuid,'habit_log',?::uuid,?,?::uuid,?::bigint)",user,source,awarded?"granted":"limit_reached",grant,revision);
        } else {
            var decision=decisions.getFirst();
            if(decision.path("outcome").asString().equals("granted")) {
                grant=decision.path("grant").asString();
                boolean active=db.one("select to_jsonb(active) from xp_events where user_id=?::uuid and id=?::uuid",user,grant).asBoolean();
                if(active!=event.done()) transition=event.done()?"restore":"reverse";
                db.execute("update xp_events set active=?::boolean,revision=?::bigint where user_id=?::uuid and id=?::uuid",Boolean.toString(event.done()),revision,user,grant);
            }
            db.execute("update xp_award_decisions set revision=?::bigint where user_id=?::uuid and source_type='habit_log' and source_id=?::uuid",revision,user,source);
        }
        if(transition!=null) db.execute("""
            insert into xp_transitions(user_id,operation_id,xp_event_id,kind,accepted_at,revision)
            values(?::uuid,?::uuid,?::uuid,?,?::timestamptz,?::bigint)
            """,user,event.operationId(),grant,transition,event.acceptedAt(),revision);
        db.execute("""
            insert into xp_daily_budgets(user_id,day_key,module,consumed,due_habit_count,revision)
            values(?::uuid,?::date,'habits',?::int,?::int,?::bigint)
            on conflict(user_id,day_key,module) do update set consumed=xp_daily_budgets.consumed+excluded.consumed,
            due_habit_count=excluded.due_habit_count,revision=excluded.revision
            """,user,event.dayKey(),Integer.toString(cost),Integer.toString(event.dueHabits()),revision);
    }
    @EventListener public void onHabitDeleted(HabitDeleted event) {
        if(!TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("xp_requires_domain_transaction");
        String user=event.userId(),revision=event.revision();
        // One statement for every day of the habit, instead of two round trips per day.
        var days=Json.array();event.habitDayIds().forEach(days::add);
        if(!days.isEmpty()) db.execute("""
            with reversed as (update xp_events set active=false,revision=?::bigint where user_id=?::uuid and source_type='habit_log' and active
                and source_id in (select value::uuid from jsonb_array_elements_text(?::jsonb)) returning id)
            insert into xp_transitions(user_id,operation_id,xp_event_id,kind,accepted_at,revision)
            select ?::uuid,?::uuid,id,'reverse',?::timestamptz,?::bigint from reversed
            """,revision,user,days.toString(),user,event.operationId(),event.acceptedAt(),revision);
        refreshBudgetCounts(user,event.startDayKey(),revision);
    }

    @EventListener public void onHabitScheduleChanged(HabitScheduleChanged event) {
        if(!TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("xp_requires_domain_transaction");
        refreshBudgetCounts(event.userId(),event.effectiveDayKey(),event.revision());
    }

    private void refreshBudgetCounts(String user,String firstDay,String revision) {
        var budgets=db.rows("select to_jsonb(day_key) from xp_daily_budgets where user_id=?::uuid and module='habits' and day_key>=?::date",user,firstDay);
        // Only a count that actually changes takes the revision: an untouched day stays out of the feed, so a long
        // history no longer crosses the 32-entity limit and forces every other device to resync.
        for(var day:budgets) {
            String count=Integer.toString(habits.dueCount(user,day.asString()));
            db.execute("update xp_daily_budgets set due_habit_count=?::int,revision=?::bigint where user_id=?::uuid and module='habits' and day_key=?::date and due_habit_count<>?::int",
                count,revision,user,day.asString(),count);
        }
    }
    /**
     * Task completion XP (REQ-TAR-004, REQ-GAM-001/002/002a/003/003a/005/006, Q95/Q96/Q196/Q197): one decision per
     * task ({@code task_completion}, source = task id), module {@code tasks} with its fixed cap. Runs in the
     * command transaction, so a failure here rolls back the task, the receipt and the feed.
     */
    @EventListener public void onTaskCompletionChanged(TaskCompletionChanged event) {
        if(!TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("xp_requires_domain_transaction");
        String user=event.userId(),source=event.taskId(),revision=event.revision();
        var rows=db.rows("""
            select jsonb_build_object('outcome',d.outcome,'grant',d.xp_event_id,'amount',x.amount,'day',x.day_key,'cost',x.budget_cost,'active',x.active,
            'anchor',to_char(x.anchor_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
            from xp_award_decisions d left join xp_events x on x.user_id=d.user_id and x.id=d.xp_event_id
            where d.user_id=?::uuid and d.source_type='task_completion' and d.source_id=?::uuid
            """,user,source);
        TaskXp.Grant existing=null;String grant=null;
        if(!rows.isEmpty()) {
            var row=rows.getFirst();
            if(row.path("outcome").asString().equals("granted")) {
                grant=row.path("grant").asString();
                existing=new TaskXp.Grant(TaskXp.Decision.GRANTED,row.path("amount").asInt(),row.path("day").asString(),row.path("cost").asInt(),
                    Instant.parse(row.path("anchor").asString()),row.path("active").asBoolean());
            } else existing=new TaskXp.Grant(TaskXp.Decision.LIMIT_REACHED,0,null,0,null,false);
        }
        String transition=null;
        if(event.done()) {
            int consumed=db.rows("select to_jsonb(consumed) from xp_daily_budgets where user_id=?::uuid and day_key=?::date and module='tasks'",user,event.dayKey())
                .stream().mapToInt(v->v.asInt()).findFirst().orElse(0);
            var result=TaskXp.complete(existing,new TaskXp.CompletionInput(event.priority(),event.subtask(),
                event.createdAt(),event.completedAt(),event.dayKey(),consumed));
            switch(result.transition()) {
                case GRANT -> {
                    var decided=result.grant();grant=Json.id();transition="grant";
                    db.execute("""
                        insert into xp_events(user_id,id,source_type,source_id,amount,day_key,module,budget_cost,active,anchor_at,revision)
                        values(?::uuid,?::uuid,'task_completion',?::uuid,?::int,?::date,'tasks',?::int,true,?::timestamptz,?::bigint)
                        """,user,grant,source,Integer.toString(decided.amount()),decided.dayKey(),Integer.toString(decided.budgetCost()),decided.anchor().toString(),revision);
                    decide(user,source,"granted",grant,revision);
                    budget(user,event.dayKey(),result.consumption(),revision);
                }
                case LIMIT_REACHED -> {decide(user,source,"limit_reached",null,revision);budget(user,event.dayKey(),0,revision);}
                case RESTORE -> transition="restore";
                case NONE,INELIGIBLE -> {}
            }
        } else if(TaskXp.revert(existing,event.at()).transition()==TaskXp.ReversalTransition.REVERSE) transition="reverse";
        if(transition==null||transition.equals("grant")) {if(transition!=null) record(user,event,grant,transition);return;}
        // Restore and reverse only flip the original grant: same value, day and consumed budget (REQ-GAM-003a).
        db.execute("update xp_events set active=?::boolean,revision=?::bigint where user_id=?::uuid and id=?::uuid",Boolean.toString(transition.equals("restore")),revision,user,grant);
        db.execute("update xp_award_decisions set revision=?::bigint where user_id=?::uuid and source_type='task_completion' and source_id=?::uuid",revision,user,source);
        record(user,event,grant,transition);
    }
    private void decide(String user,String source,String outcome,String grant,String revision) {
        db.execute("insert into xp_award_decisions(user_id,source_type,source_id,outcome,xp_event_id,revision) values(?::uuid,'task_completion',?::uuid,?,?::uuid,?::bigint)",
            user,source,outcome,grant,revision);
    }
    private void budget(String user,String day,int cost,String revision) {
        db.execute("""
            insert into xp_daily_budgets(user_id,day_key,module,consumed,due_habit_count,revision) values(?::uuid,?::date,'tasks',?::int,0,?::bigint)
            on conflict(user_id,day_key,module) do update set consumed=xp_daily_budgets.consumed+excluded.consumed,revision=excluded.revision
            """,user,day,Integer.toString(cost),revision);
    }
    private void record(String user,TaskCompletionChanged event,String grant,String kind) {
        db.execute("insert into xp_transitions(user_id,operation_id,xp_event_id,kind,accepted_at,revision) values(?::uuid,?::uuid,?::uuid,?,?::timestamptz,?::bigint)",
            user,event.operationId(),grant,kind,event.acceptedAt(),event.revision());
    }
    /**
     * REQ-CTA-011 (Q350): erases every gamification row of a deleted account, inside the purge's tenant transaction.
     * Runs before the habits' purge, since {@code habit_streaks} references habits without cascade.
     */
    public void purge(String user) {
        for(String table:List.of("user_achievements","xp_award_decisions","xp_transitions","xp_events","xp_daily_budgets","streak_protections","habit_streaks"))
            db.execute("delete from "+table+" where user_id=?::uuid",user);
    }
    public List<Entity> projections(String user) {return projections(user,null);}
    /** With a revision, only the rows that revision wrote (the push reads its own changes, not the whole history). */
    public List<Entity> projections(String user,String revision) {
        var result=new ArrayList<Entity>();
        String filter=revision==null?"":" and revision=?::bigint";
        String[] args=revision==null?new String[]{user}:new String[]{user,revision};
        // Issue 11 / Q196: task grants carry the anchor of their 24 h window, so the app reverts exactly like the server.
        // Read through to_jsonb so that this projection also runs on a pre-V7.1 schema (migration replay tests).
        db.rows("""
            select jsonb_build_object('grantId',id,'sourceType',source_type,'sourceId',source_id,'amount',amount,'dayKey',day_key,'module',module,
            'budgetCost',budget_cost,'active',active,'revision',revision::text)
            || case when source_type='habit_log' then jsonb_build_object('habitDayId',source_id)
            else jsonb_build_object('anchorAt',to_char((to_jsonb(x)->>'anchor_at')::timestamptz at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) end
            from xp_events x where user_id=?::uuid and module in ('habits','tasks')%s
            """.formatted(filter),args).forEach(v->result.add(new Entity("xpGrant",v)));
        db.rows("""
            select jsonb_build_object('sourceType',source_type,'sourceId',source_id,'outcome',outcome,'grantId',xp_event_id,'revision',revision::text)
            || case when source_type='habit_log' then jsonb_build_object('habitDayId',source_id) else '{}'::jsonb end
            from xp_award_decisions where user_id=?::uuid%s
            """.formatted(filter),args).forEach(v->result.add(new Entity("xpDecision",v)));
        db.rows("""
            select jsonb_build_object('dayKey',day_key,'module',module,'consumed',consumed,'dueHabitCount',due_habit_count,
            'limit',case when module='tasks' then 150 else greatest(150,15*due_habit_count) end,'revision',revision::text) from xp_daily_budgets where user_id=?::uuid%s
            """.formatted(filter),args).forEach(v->result.add(new Entity("xpBudget",v)));
        db.rows("""
            select jsonb_build_object('operationId',operation_id,'grantId',xp_event_id,'kind',kind,
            'acceptedAt',to_char(accepted_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'revision',revision::text)
            from xp_transitions where user_id=?::uuid%s
            """.formatted(filter),args).forEach(v->result.add(new Entity("xpTransition",v)));
        return result;
    }
}
