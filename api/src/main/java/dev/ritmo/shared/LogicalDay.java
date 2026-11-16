package dev.ritmo.shared;
import java.time.*;
import tools.jackson.databind.JsonNode;

/** Logical day (day_key) of an instant in the profile time context; shared by habits and tasks XP. */
public final class LogicalDay {
    private LogicalDay() {}
    public static LocalDate of(Instant instant,JsonNode context) {
        try {
            if(!ZoneId.getAvailableZoneIds().contains(context.path("timezone").asString())) throw new IllegalArgumentException();
            ZoneId zone=ZoneId.of(context.path("timezone").asString());int hour=context.path("dayStartHour").asInt();
            if(hour<0||hour>23) throw new IllegalArgumentException();
            LocalDate date=instant.atZone(zone).toLocalDate();
            LocalDateTime wall=date.atTime(hour,0);
            var offsets=zone.getRules().getValidOffsets(wall);
            Instant boundary=offsets.isEmpty()?zone.getRules().getTransition(wall).getInstant():wall.toInstant(offsets.getFirst());
            return instant.isBefore(boundary)?date.minusDays(1):date;
        } catch(DateTimeException|IllegalArgumentException e) {throw new BusinessFailure("day_invalid");}
    }
}
