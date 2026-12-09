package dev.ritmo.habits;
import java.util.List;

/**
 * {@code weeklyQuota} is N for a habit under a {@code times_per_week} rule on {@code dayKey}, otherwise 0. The fulfilment
 * then competes only with {@code weekSources}, the other habit days of the same logical week (Q280/Q284).
 */
public record HabitChanged(String userId,String habitDayId,String dayKey,boolean done,int dueHabits,
    String revision,String operationId,String acceptedAt,int weeklyQuota,List<String> weekSources) {}
