package dev.ritmo;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.ritmo.shared.Json;
import dev.ritmo.tasks.domain.Recurrence;
import dev.ritmo.tasks.domain.Recurrence.RecurrenceException;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Optional;
import java.util.OptionalInt;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import tools.jackson.databind.JsonNode;

/** Runs contracts/primeiro-marco/rrule-fixtures.json, shared with app/test/rrule.test.ts (REQ-TAR-005/005a). */
class RecurrenceTests {
    private static final JsonNode FIXTURES=load();

    private static JsonNode load() {
        try { return Json.read(Files.readString(Path.of("../contracts/primeiro-marco/rrule-fixtures.json"))); }
        catch(IOException e) { throw new IllegalStateException(e); }
    }

    private static String text(JsonNode node,String field) { return node.path(field).asString(); }
    private static LocalDate date(JsonNode node,String field) { return Recurrence.civilDate(text(node,field)); }

    private static void rejects(Executable action,String code,String label) {
        RecurrenceException error=assertThrows(RecurrenceException.class,action,label);
        assertEquals(code,error.code(),label);
    }

    @Test
    void parsesTheQ208SubsetIntoOneCanonicalFormAndRejectsEverythingElseAlike() {
        for(JsonNode item:FIXTURES.path("parse")) {
            String input=text(item,"input");
            if(item.has("canonical")) {
                String canonical=Recurrence.format(Recurrence.parse(input));
                assertEquals(text(item,"canonical"),canonical,input);
                assertEquals(canonical,Recurrence.format(Recurrence.parse(canonical)),input+" is stable");
            } else rejects(()->Recurrence.parse(input),text(item,"error"),input);
        }
    }

    @Test
    void dateOfAndPositionOfWalkTheSharedCalendarFixtures() {
        for(JsonNode item:FIXTURES.path("occurrences")) {
            String name=text(item,"name");
            Recurrence.Rule rule=Recurrence.parse(text(item,"rule"));
            LocalDate anchor=date(item,"anchor");
            int position=0;
            for(JsonNode expected:item.path("dates")) {
                position+=1;
                LocalDate day=Recurrence.civilDate(expected.asString());
                assertEquals(Optional.of(day),Recurrence.dateOf(anchor,rule,position),name+" #"+position);
                assertEquals(OptionalInt.of(position),Recurrence.positionOf(anchor,rule,day),name+" "+day);
            }
            if(item.path("ends").asBoolean()) assertEquals(Optional.empty(),Recurrence.dateOf(anchor,rule,position+1),name+" ends");
            else assertEquals(item.path("take").asInt(),position,name+" keeps going");
        }
        for(JsonNode item:FIXTURES.path("nonMembers"))
            assertEquals(OptionalInt.empty(),Recurrence.positionOf(date(item,"anchor"),Recurrence.parse(text(item,"rule")),date(item,"date")),text(item,"rule")+" "+text(item,"date"));
    }

    @Test
    void seriesNeedsAValidAnchorAndUntilOnOrAfterItQ222() {
        for(JsonNode item:FIXTURES.path("seriesErrors")) {
            String name=text(item,"name"),code=text(item,"error");
            rejects(()->{
                LocalDate anchor=date(item,"anchor");
                Recurrence.dateOf(anchor,Recurrence.parse(text(item,"rule")),1);
            },code,name);
            rejects(()->{
                LocalDate anchor=date(item,"anchor");
                Recurrence.next(anchor,Recurrence.parse(text(item,"rule")),1,anchor);
            },code,name);
        }
    }

    @Test
    void nextComesFromTheScheduledPositionAndSkipsOverduePositions() {
        for(JsonNode item:FIXTURES.path("next")) {
            JsonNode expected=item.path("expected");
            Optional<Recurrence.Occurrence> want=expected.isNull()?Optional.empty()
                :Optional.of(new Recurrence.Occurrence(expected.path("position").asInt(),date(expected,"date")));
            assertEquals(want,Recurrence.next(date(item,"anchor"),Recurrence.parse(text(item,"rule")),item.path("scheduledPosition").asInt(),date(item,"today")),text(item,"name"));
        }
        for(JsonNode item:FIXTURES.path("nextErrors"))
            rejects(()->Recurrence.next(date(item,"anchor"),Recurrence.parse(text(item,"rule")),item.path("scheduledPosition").asInt(),date(item,"today")),text(item,"error"),text(item,"name"));
    }

    @Test
    void dueTimeStaysTheProfileLocalTimeAcrossDst() {
        for(JsonNode item:FIXTURES.path("dueAt")) {
            String label=text(item,"date")+" "+text(item,"time")+" "+text(item,"timezone");
            assertEquals(Instant.parse(text(item,"instant")),Recurrence.dueAt(date(item,"date"),Recurrence.localTime(text(item,"time")),Recurrence.zone(text(item,"timezone"))),label);
        }
        for(JsonNode item:FIXTURES.path("dueAtErrors"))
            rejects(()->Recurrence.dueAt(date(item,"date"),Recurrence.localTime(text(item,"time")),Recurrence.zone(text(item,"timezone"))),text(item,"error"),text(item,"date")+" "+text(item,"time")+" "+text(item,"timezone"));
    }

    @Test
    void anchorIsTheCivilDueDateOrTodayWithoutDueDate() {
        for(JsonNode item:FIXTURES.path("anchorFor")) {
            LocalDate dueDate=item.path("dueDate").isNull()?null:date(item,"dueDate");
            Instant dueAt=item.path("dueAt").isNull()?null:Recurrence.instant(text(item,"dueAt"));
            assertEquals(date(item,"anchor"),Recurrence.anchorFor(dueDate,dueAt,Recurrence.zone(text(item,"timezone")),date(item,"today")),text(item,"name"));
        }
        rejects(()->Recurrence.anchorFor(LocalDate.parse("2026-11-20"),Instant.parse("2026-11-16T02:30:00Z"),Recurrence.zone("America/Sao_Paulo"),LocalDate.parse("2026-11-15")),"validation_failed","dueDate XOR dueAt");
    }

    @Test
    void positionsRoundTripAcrossDecadesAndLongAbsencesStayOneOccurrence() {
        String[][] cases={{"FREQ=DAILY;INTERVAL=7","2024-01-29"},{"FREQ=WEEKLY;INTERVAL=3;BYDAY=MO,SA,SU","2024-01-29"},{"FREQ=MONTHLY;BYMONTHDAY=29,30,31","2024-01-29"},{"FREQ=MONTHLY;INTERVAL=7","2024-01-31"}};
        for(String[] item:cases) {
            Recurrence.Rule rule=Recurrence.parse(item[0]);
            LocalDate anchor=LocalDate.parse(item[1]),previous=LocalDate.MIN;
            for(int position=1;position<=400;position++) {
                LocalDate day=Recurrence.dateOf(anchor,rule,position).orElseThrow();
                assertTrue(day.isAfter(previous),item[0]+" #"+position+" increases");
                assertEquals(OptionalInt.of(position),Recurrence.positionOf(anchor,rule,day),item[0]+" "+day);
                previous=day;
            }
        }
        Recurrence.Rule daily=Recurrence.parse("FREQ=DAILY");
        long started=System.nanoTime();
        assertEquals(Optional.of(new Recurrence.Occurrence(9816,LocalDate.parse("2026-11-15"))),Recurrence.next(LocalDate.parse("2000-01-01"),daily,1,LocalDate.parse("2026-11-15")));
        assertEquals(OptionalInt.of(9816),Recurrence.positionOf(LocalDate.parse("2000-01-01"),daily,LocalDate.parse("2026-11-15")));
        assertTrue(System.nanoTime()-started<500_000_000L,"skip is bounded");
    }
}
