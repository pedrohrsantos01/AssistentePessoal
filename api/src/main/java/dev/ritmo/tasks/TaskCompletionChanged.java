package dev.ritmo.tasks;
import dev.ritmo.tasks.domain.TaskPriority;
import java.time.Instant;

/**
 * Synchronous completion transition of a task, published inside the command transaction (spec/13 §1/§5).
 * {@code done=true}: completion with the client {@code createdAt}/{@code completedAt} (Q96) and its logical
 * {@code dayKey}. {@code done=false}: reopening at {@code at}, the client instant of the intent, which ends the
 * 24 h window (Q95/Q196); {@code dayKey} and {@code completedAt} are then null.
 */
public record TaskCompletionChanged(String userId,String taskId,TaskPriority priority,boolean subtask,Instant createdAt,
    Instant completedAt,String dayKey,boolean done,Instant at,String revision,String operationId,String acceptedAt) {}
