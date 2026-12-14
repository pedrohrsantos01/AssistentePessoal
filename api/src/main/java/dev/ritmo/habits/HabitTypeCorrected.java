package dev.ritmo.habits;

/** The habit restarts under another type or unit, without any record of its own; the record it reached is kept (Q325). */
public record HabitTypeCorrected(String userId,String habitId) {}
