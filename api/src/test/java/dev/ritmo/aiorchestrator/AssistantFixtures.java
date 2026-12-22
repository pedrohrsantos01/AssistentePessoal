package dev.ritmo.aiorchestrator;

import dev.ritmo.shared.Json;
import tools.jackson.databind.node.ObjectNode;

/** The context the fixtures were recorded against: a Sunday noon in São Paulo, two habits and two tasks. */
final class AssistantFixtures {
    private AssistantFixtures() {}
    static final String BINARY_HABIT="01996300-0000-7000-8000-0000000000a1",WATER_HABIT="01996300-0000-7000-8000-0000000000a2";
    static final String MARKET_TASK="01996300-0000-7000-8000-0000000000b1",CALL_TASK="01996300-0000-7000-8000-0000000000b2";
    static final String NOW="2026-12-20T15:00:00Z";

    static ObjectNode request(String text) {return request(text,"Ligar para o banco");}
    /** A valid AiInterpretRequest whose second task carries the given title. */
    static ObjectNode request(String text,String secondTaskTitle) {
        var context=Json.object().put("screen","briefing").put("now",NOW);
        context.set("timeContext",Json.object().put("timezone","America/Sao_Paulo").put("dayStartHour",4));
        context.set("habits",Json.array()
            .add(Json.object().put("habitId",BINARY_HABIT).put("title","Meditar").put("habitType","binary").putNull("unit"))
            .add(Json.object().put("habitId",WATER_HABIT).put("title","Beber água").put("habitType","quantitative").put("unit","L")));
        context.set("tasks",Json.array()
            .add(Json.object().put("taskId",MARKET_TASK).put("title","Ir ao mercado").put("dueDate","2026-12-20").putNull("dueAt"))
            .add(Json.object().put("taskId",CALL_TASK).put("title",secondTaskTitle).putNull("dueDate").putNull("dueAt")));
        var body=Json.object().put("text",text).put("inputMode","text");
        body.set("context",context);
        return body;
    }
}
