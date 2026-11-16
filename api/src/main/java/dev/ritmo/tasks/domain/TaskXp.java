package dev.ritmo.tasks.domain;

import java.time.Duration;
import java.time.Instant;
import java.util.Locale;

/**
 * Task XP rules (REQ-TAR-004, REQ-GAM-002/002a/003a/005/006, Q95/Q96/Q196/Q197), mirrored by
 * app/src/features/tasks/domain/xp.ts and checked by the shared task-fixtures.json.
 * Pure: the caller supplies the logical day key and the day's consumed budget of module tasks.
 */
public final class TaskXp {
    private TaskXp() {}
    public static final int CAP=150;
    public static final Duration DOUBLE_COST_WINDOW=Duration.ofSeconds(10);
    public static final Duration REVERT_WINDOW=Duration.ofHours(24);

    public enum Decision { GRANTED, LIMIT_REACHED; public String wire() { return name().toLowerCase(Locale.ROOT); } }
    public enum CompletionTransition { GRANT, LIMIT_REACHED, RESTORE, NONE, INELIGIBLE; public String wire() { return name().toLowerCase(Locale.ROOT); } }
    public enum ReversalTransition { REVERSE, NONE; public String wire() { return name().toLowerCase(Locale.ROOT); } }

    /** First eligible decision, immutable except for {@code active}; {@code anchor} is the granting completed_at. */
    public record Grant(Decision decision,int amount,String dayKey,int budgetCost,Instant anchor,boolean active) {
        Grant withActive(boolean value) { return new Grant(decision,amount,dayKey,budgetCost,anchor,value); }
    }
    public record CompletionInput(TaskPriority priority,boolean subtask,Instant createdAt,Instant completedAt,String dayKey,int consumed) {}
    /** {@code grant} is null only when no decision exists (ineligible subtask). */
    public record Completion(CompletionTransition transition,Grant grant,int consumption) {}
    public record Reversal(ReversalTransition transition,Grant grant) {}

    public static int amount(TaskPriority priority,boolean subtask) {
        if(subtask) return 0;
        return switch(priority) { case NONE,LOW->5; case MEDIUM->8; case HIGH->12; };
    }

    public static int budgetCost(int amount,Instant createdAt,Instant completedAt) {
        return Duration.between(createdAt,completedAt).compareTo(DOUBLE_COST_WINDOW)<0?amount*2:amount;
    }

    /** @param grant the existing decision for this completion, or null. */
    public static Completion complete(Grant grant,CompletionInput input) {
        if(grant!=null) {
            if(grant.decision()==Decision.GRANTED&&!grant.active()) return new Completion(CompletionTransition.RESTORE,grant.withActive(true),0);
            return new Completion(CompletionTransition.NONE,grant,0);
        }
        int amount=amount(input.priority(),input.subtask());
        if(amount==0) return new Completion(CompletionTransition.INELIGIBLE,null,0);
        int cost=budgetCost(amount,input.createdAt(),input.completedAt());
        boolean fits=input.consumed()+cost<=CAP;
        Grant decided=new Grant(fits?Decision.GRANTED:Decision.LIMIT_REACHED,amount,input.dayKey(),cost,input.completedAt(),fits);
        return fits?new Completion(CompletionTransition.GRANT,decided,cost):new Completion(CompletionTransition.LIMIT_REACHED,decided,0);
    }

    /** Uncomplete, cancel and delete revert alike: only an active grant, only within 24 h of its anchor. */
    public static Reversal revert(Grant grant,Instant at) {
        if(grant==null||!grant.active()||Duration.between(grant.anchor(),at).compareTo(REVERT_WINDOW)>0) return new Reversal(ReversalTransition.NONE,grant);
        return new Reversal(ReversalTransition.REVERSE,grant.withActive(false));
    }
}
