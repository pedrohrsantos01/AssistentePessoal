package dev.ritmo.tasks.domain;

import java.util.Locale;

/** Task priority as stored in {@code tasks.priority} (spec/00 §13.1). */
public enum TaskPriority {
    NONE, LOW, MEDIUM, HIGH;

    public static TaskPriority fromWire(String value) {
        for(TaskPriority priority:values()) if(priority.wire().equals(value)) return priority;
        throw new IllegalArgumentException("unknown priority");
    }
    public String wire() { return name().toLowerCase(Locale.ROOT); }
}
