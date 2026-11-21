package dev.ritmo;

import dev.ritmo.shared.BusinessFailure;
import dev.ritmo.shared.Entity;
import dev.ritmo.shared.Json;
import dev.ritmo.shared.LogicalDay;
import dev.ritmo.tasks.domain.ClientInstant;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class TaskFoundationUnitTests {
    @Test void logicalDayIsSharedAndHonoursTheProfileDayStart() {
        var context=Json.read("{\"timezone\":\"America/Sao_Paulo\",\"dayStartHour\":4}");
        // 06:59Z = 03:59 local: still the previous logical day.
        assertThat(LogicalDay.of(Instant.parse("2026-09-25T06:59:00Z"),context)).isEqualTo(LocalDate.parse("2026-09-24"));
        assertThat(LogicalDay.of(Instant.parse("2026-09-25T07:00:00Z"),context)).isEqualTo(LocalDate.parse("2026-09-25"));
        assertThatThrownBy(()->LogicalDay.of(Instant.parse("2026-09-25T07:00:00Z"),Json.read("{\"timezone\":\"Mars/Base\",\"dayStartHour\":4}")))
            .isInstanceOf(BusinessFailure.class).extracting(e->((BusinessFailure)e).code).isEqualTo("day_invalid");
        assertThatThrownBy(()->LogicalDay.of(Instant.parse("2026-09-25T07:00:00Z"),Json.read("{\"timezone\":\"UTC\",\"dayStartHour\":24}")))
            .isInstanceOf(BusinessFailure.class);
    }
    @Test void entityKeysCoverTasksTagsAndSeparateBudgetsByModule() {
        String id="01996300-0000-7000-8000-000000000003";
        assertThat(new Entity("task",Json.object().put("taskId",id)).key()).isEqualTo("task:"+id);
        assertThat(new Entity("tag",Json.object().put("tagId",id)).key()).isEqualTo("tag:"+id);
        assertThat(new Entity("xpBudget",Json.object().put("dayKey","2026-09-25").put("module","habits")).key()).isEqualTo("xpBudget:2026-09-25:habits");
        assertThat(new Entity("xpBudget",Json.object().put("dayKey","2026-09-25").put("module","tasks")).key()).isEqualTo("xpBudget:2026-09-25:tasks");
        // Habit decisions keep their established key; task decisions are keyed by their source.
        assertThat(new Entity("xpDecision",Json.object().put("habitDayId",id).put("sourceType","habit_log").put("sourceId",id)).key()).isEqualTo("xpDecision:"+id);
        assertThat(new Entity("xpDecision",Json.object().put("sourceType","task_completion").put("sourceId",id)).key()).isEqualTo("xpDecision:"+id);
        assertThat(new Entity("tombstone",Json.object().put("entityKind","task").put("entityId",id)).key()).isEqualTo("tombstone:"+id);
    }
    @Test void aClientInstantUpToFiveMinutesAheadIsClampedToTheAcceptanceAndBeyondIsRefused() {
        // Q263 (21/11/2026) over Q96: a device clock slightly fast is tolerated; the stored instant is never in the future.
        Instant accepted=Instant.parse("2026-11-21T12:00:00Z");
        assertThat(ClientInstant.TOLERANCE).isEqualTo(Duration.ofMinutes(5));
        assertThat(ClientInstant.accept(accepted.plusSeconds(1),accepted)).contains(accepted);
        assertThat(ClientInstant.accept(accepted.plusSeconds(299),accepted)).contains(accepted);
        assertThat(ClientInstant.accept(accepted.plusSeconds(300),accepted)).contains(accepted);
        assertThat(ClientInstant.accept(accepted.plusSeconds(301),accepted)).isEmpty();
        assertThat(ClientInstant.accept(accepted,accepted)).contains(accepted);
        assertThat(ClientInstant.accept(accepted.minusSeconds(60),accepted)).contains(accepted.minusSeconds(60));
    }
}
