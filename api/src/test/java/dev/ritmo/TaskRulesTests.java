package dev.ritmo;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.ritmo.shared.Json;
import dev.ritmo.tasks.domain.TaskExpression;
import dev.ritmo.tasks.domain.TaskPriority;
import dev.ritmo.tasks.domain.TaskTitle;
import dev.ritmo.tasks.domain.TaskXp;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.TreeMap;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

/** Pure task rules against the fixtures shared with app/test/tasks-domain.test.ts. */
class TaskRulesTests {
    private static final JsonNode FIXTURES=load();

    private static JsonNode load() {
        try { return Json.read(Files.readString(Path.of("../contracts/primeiro-marco/task-fixtures.json"))); }
        catch(IOException e) { throw new IllegalStateException(e); }
    }
    private static String build(JsonNode segments) {
        StringBuilder text=new StringBuilder();
        for(JsonNode segment:segments) text.append(segment.get(0).asString().repeat(segment.get(1).asInt()));
        return text.toString();
    }
    private static TaskPriority priority(JsonNode node) { return TaskPriority.fromWire(node.asString()); }

    @Test void xpAmountFollowsPriorityAndSubtasksNeverEarn() {
        assertEquals(150,TaskXp.CAP);
        for(JsonNode c:FIXTURES.get("xpAmount"))
            assertEquals(c.get("expected").asInt(),TaskXp.amount(priority(c.get("priority")),c.get("subtask").asBoolean()),c.toString());
    }

    @Test void completionUnderTenSecondsDoublesTheBudgetCost() {
        for(JsonNode c:FIXTURES.get("budgetCost"))
            assertEquals(c.get("expected").asInt(),TaskXp.budgetCost(c.get("amount").asInt(),Instant.parse(c.get("createdAt").asString()),Instant.parse(c.get("completedAt").asString())),c.toString());
    }

    @Test void xpSequencesMatchTheSharedFixtures() {
        for(JsonNode sequence:FIXTURES.get("xpSequences")) {
            String name=sequence.get("name").asString();
            Map<String,Integer> consumed=new HashMap<>();
            sequence.get("consumed").properties().forEach(entry->consumed.put(entry.getKey(),entry.getValue().asInt()));
            TaskPriority priority=priority(sequence.get("priority"));
            boolean subtask=sequence.get("subtask").asBoolean();
            Instant createdAt=Instant.parse(sequence.get("createdAt").asString());
            TaskXp.Grant grant=null;
            int index=0;
            for(JsonNode step:sequence.get("steps")) {
                String label=name+" step "+index++;
                Instant at=Instant.parse(step.get("at").asString());
                if(step.get("action").asString().equals("complete")) {
                    String dayKey=step.get("dayKey").asString();
                    TaskXp.Completion outcome=TaskXp.complete(grant,new TaskXp.CompletionInput(priority,subtask,createdAt,at,dayKey,consumed.getOrDefault(dayKey,0)));
                    assertEquals(step.get("transition").asString(),outcome.transition().wire(),label);
                    assertEquals(step.get("consumption").asInt(),outcome.consumption(),label);
                    if(outcome.consumption()>0) consumed.merge(outcome.grant().dayKey(),outcome.consumption(),Integer::sum);
                    grant=outcome.grant();
                } else {
                    TaskXp.Reversal outcome=TaskXp.revert(grant,at);
                    assertEquals(step.get("transition").asString(),outcome.transition().wire(),label);
                    grant=outcome.grant();
                }
                JsonNode expected=step.get("grant");
                if(expected.isNull()) { assertNull(grant,label); continue; }
                assertEquals(expected.get("decision").asString(),grant.decision().wire(),label);
                assertEquals(expected.get("amount").asInt(),grant.amount(),label);
                assertEquals(expected.get("dayKey").asString(),grant.dayKey(),label);
                assertEquals(expected.get("budgetCost").asInt(),grant.budgetCost(),label);
                assertEquals(Instant.parse(expected.get("anchor").asString()),grant.anchor(),label);
                assertEquals(expected.get("active").asBoolean(),grant.active(),label);
            }
            Map<String,Integer> expectedConsumed=new TreeMap<>();
            sequence.get("finalConsumed").properties().forEach(entry->expectedConsumed.put(entry.getKey(),entry.getValue().asInt()));
            assertEquals(expectedConsumed,new TreeMap<>(consumed),name);
        }
    }

    @Test void consumptionNeverExceedsTheCapWhenTheDayIsAlreadyOverIt() {
        TaskXp.Completion outcome=TaskXp.complete(null,new TaskXp.CompletionInput(TaskPriority.NONE,false,Instant.EPOCH,Instant.ofEpochSecond(60),"2026-11-12",151));
        assertEquals(TaskXp.CompletionTransition.LIMIT_REACHED,outcome.transition());
        assertEquals(0,outcome.consumption());
    }

    @Test void titleIsNfcTrimmedWithACodePointCounter() {
        assertEquals(500,TaskTitle.MAX);
        for(JsonNode c:FIXTURES.get("title")) {
            String input=c.has("input")?c.get("input").asString():build(c.get("segments"));
            if(c.has("normalized")) assertEquals(c.get("normalized").asString(),TaskTitle.normalize(input));
            TaskTitle.Counter counter=TaskTitle.counter(input);
            String label=c.toString().substring(0,Math.min(80,c.toString().length()));
            assertEquals(c.get("length").asInt(),counter.length(),label);
            assertEquals(c.get("remaining").asInt(),counter.remaining(),label);
            assertEquals(c.get("valid").asBoolean(),counter.valid(),label);
        }
        TaskTitle.Counter edge=TaskTitle.counter("a".repeat(2000));
        assertFalse(edge.valid());
        assertEquals(-1500,edge.remaining());
    }

    @Test void titleExpressionsFollowTheRestrictedGrammar() {
        for(JsonNode c:FIXTURES.get("expression")) {
            String title=c.has("title")?c.get("title").asString():build(c.get("segments"));
            String label=title.substring(0,Math.min(60,title.length()));
            var result=TaskExpression.evaluate(title);
            if(c.get("result").isNull()) { assertTrue(result.isEmpty(),label); continue; }
            String expression=c.has("expressionSegments")?build(c.get("expressionSegments")):c.get("expression").asString();
            assertEquals(new TaskExpression.Result(expression,c.get("result").asString()),result.orElseThrow(),label);
        }
    }

    @Test void unknownPriorityIsRejected() {
        org.junit.jupiter.api.Assertions.assertThrows(IllegalArgumentException.class,()->TaskPriority.fromWire("urgent"));
    }
}
