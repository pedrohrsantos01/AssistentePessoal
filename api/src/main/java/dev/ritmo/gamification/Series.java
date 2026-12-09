package dev.ritmo.gamification;

import java.time.LocalDate;

/**
 * Q134/Q301: a habit reactivated on day S has a second series from S on. Its activity uses the key {@code habit@S}, so
 * protections, crossings and records never join the old series to the new one; rewards map it back to the habit.
 */
public final class Series {
    private Series() {}

    public static String of(String habit,LocalDate day,LocalDate restart) {
        return restart!=null&&!day.isBefore(restart)?habit+"@"+restart:habit;
    }

    /** The first day of a series: the restart of {@code habit@S}, otherwise the start of the habit. */
    public static LocalDate startOf(String series,LocalDate habitStart) {
        int at=series.indexOf('@');
        return at<0?habitStart:LocalDate.parse(series.substring(at+1));
    }

    public static String habitOf(String series) {
        int at=series.indexOf('@');
        return at<0?series:series.substring(0,at);
    }
}
