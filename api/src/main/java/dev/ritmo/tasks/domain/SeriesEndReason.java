package dev.ritmo.tasks.domain;

import java.util.Locale;

/** Why a series stopped generating, as stored in {@code task_series.end_reason} (text + check, Q243). */
public enum SeriesEndReason {
    /** "Esta e as próximas" ({@code series.split}). */
    SPLIT,
    /** "Não repete" / "Excluir a série" ({@code series.end}). */
    ENDED;

    public String wire() { return name().toLowerCase(Locale.ROOT); }
}
