package dev.ritmo.tasks.domain;

import java.util.Locale;

/** Task status as stored in {@code tasks.status} (text + check, spec/00 §13.1); {@code skipped} is a skipped series occurrence (Q177). */
public enum TaskStatus {
    TODO, DOING, DONE, CANCELED, SKIPPED;

    public static TaskStatus fromWire(String value) {
        for(TaskStatus status:values()) if(status.wire().equals(value)) return status;
        throw new IllegalArgumentException("unknown status");
    }
    public String wire() { return name().toLowerCase(Locale.ROOT); }
    /** The occurrence still waits for the user (REQ-TAR-005: at most one open occurrence per series). */
    public boolean open() { return this==TODO||this==DOING; }
    /** Closed with a successor rule: reopening it follows REQ-TAR-005b (Q237, Q240). */
    public boolean closed() { return this==DONE||this==CANCELED; }
}
